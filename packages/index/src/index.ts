import type { Collection, Component, IndexedFile, IndexSummary, Route, Structure } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import ignore, { type Ignore } from "ignore";
import { parseFile, routeOf } from "./parse.ts";
import { buildStructure } from "./structure.ts";

export { parseFile, routeOf };
export { buildStructure, matchesRoute, resolveImport } from "./structure.ts";

// Bump when parseFile's output changes, so old cache rows are thrown away.
const SCHEMA = 5;
const sourceFile = /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/;
const skipDirs = new Set(["node_modules", "dist", "build", "out", "coverage", "target"]);
// Hidden folders (.git, .next, .claude/worktrees, ...) and the folders above are never app source.
// Folders with their own .git (nested repos, git worktrees) are skipped in walk().
const skipped = (name: string) => name.startsWith(".") || skipDirs.has(name);

// Decision 0006: the OS cache folder, not the user's repo.
export function cacheDir(): string {
  if (process.env.RIGORA_CACHE_DIR) return process.env.RIGORA_CACHE_DIR; // tests and CI
  if (process.platform === "darwin") return join(homedir(), "Library", "Caches", "rigora");
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "rigora", "cache");
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "rigora");
}

export class ProjectIndex {
  readonly root: string;
  indexedAt = 0;
  parsed = 0; // files parsed by the last update
  private files = new Map<string, IndexedFile>();
  private db: DatabaseSync;
  private ig: Ignore;
  private running?: Promise<void>;
  private again = false;
  private watcher?: FSWatcher;

  constructor(root: string, dir = cacheDir()) {
    this.root = resolve(root);
    mkdirSync(dir, { recursive: true });
    const name = createHash("sha256").update(this.root).digest("hex").slice(0, 16);
    this.db = new DatabaseSync(join(dir, `index-${name}.db`));
    this.db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);");
    const version = this.db.prepare("SELECT value FROM meta WHERE key = 'schema'").get()?.value;
    if (version !== String(SCHEMA)) {
      this.db.exec("DROP TABLE IF EXISTS files");
      this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('schema', ?)").run(String(SCHEMA));
    }
    this.db.exec("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, mtime_ms REAL, size INTEGER, data TEXT)");
    this.ig = ignore();
    try {
      // shortcut: only the root .gitignore; nested ones are not read yet.
      this.ig.add(readFileSync(join(this.root, ".gitignore"), "utf8"));
    } catch {}
  }

  // Brings the index up to date: stats every source file, parses only new or changed ones.
  // Calls that arrive while one runs are folded into one extra run.
  update(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.sync();
      } while (this.again);
    })().finally(() => (this.running = undefined));
    return this.running;
  }

  private async sync(): Promise<void> {
    this.parsed = 0;
    const rows = new Map<string, { mtime_ms: number; size: number; data: string }>();
    for (const r of this.db.prepare("SELECT path, mtime_ms, size, data FROM files").all() as any[]) rows.set(r.path, r);
    const seen = new Set<string>();
    const upsert = this.db.prepare("INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?)");
    for (const abs of await this.walk(this.root)) {
      const path = relative(this.root, abs).split(sep).join("/");
      let st;
      try {
        st = await stat(abs);
      } catch {
        continue; // removed while walking
      }
      seen.add(path);
      const row = rows.get(path);
      if (row && row.mtime_ms === st.mtimeMs && row.size === st.size) {
        if (!this.files.has(path)) this.files.set(path, JSON.parse(row.data));
        continue;
      }
      const data = parseFile(path, await readFile(abs, "utf8"));
      this.parsed++;
      this.files.set(path, data);
      upsert.run(path, st.mtimeMs, st.size, JSON.stringify(data));
    }
    const remove = this.db.prepare("DELETE FROM files WHERE path = ?");
    for (const path of rows.keys()) if (!seen.has(path)) remove.run(path);
    for (const path of this.files.keys()) if (!seen.has(path)) this.files.delete(path);
    this.indexedAt = Date.now();
  }

  private async walk(dir: string, out: string[] = []): Promise<string[]> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === this.root) throw error;
      return out; // unreadable subfolder
    }
    for (const e of entries) {
      const abs = join(dir, e.name);
      const rel = relative(this.root, abs).split(sep).join("/");
      if (e.isDirectory()) {
        if (!skipped(e.name) && !this.ig.ignores(rel + "/") && !existsSync(join(abs, ".git"))) await this.walk(abs, out);
      } else if (e.isFile() && sourceFile.test(e.name) && !e.name.endsWith(".d.ts") && !this.ig.ignores(rel)) out.push(abs);
    }
    return out;
  }

  // Decision 0005: fs.watch in this process. Any change re-runs update(), which only parses changed files.
  // shortcut: a full stat sweep per change; fine for thousands of files, revisit for very large repos.
  watch(onChange: () => void, onError: (error: Error) => void = () => {}): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.watcher = watch(this.root, { recursive: true }, (_event, filename) => {
      const rel = String(filename ?? "").split(sep).join("/");
      if (rel.split("/").slice(0, -1).some(skipped) || (rel && this.ig.ignores(rel))) return;
      clearTimeout(timer);
      timer = setTimeout(() => this.update().then(onChange, onError), 50);
    });
    this.watcher.on("error", onError);
  }

  get routes(): Route[] {
    return [...this.files.values()].flatMap((f) => routeOf(f) ?? []).sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  }

  get components(): Component[] {
    return [...this.files.values()].flatMap((f) => f.components).sort((a, b) => a.name.localeCompare(b.name));
  }

  get collections(): Collection[] {
    return [...this.files.values()].flatMap((f) => f.collections).sort((a, b) => a.slug.localeCompare(b.slug));
  }

  structure(): Structure {
    let tsconfig: string | undefined;
    try {
      tsconfig = readFileSync(join(this.root, "tsconfig.json"), "utf8");
    } catch {}
    return buildStructure([...this.files.values()], tsconfig);
  }

  summary(): IndexSummary {
    const collections = this.collections.filter((c) => !c.global).length;
    return { files: this.files.size, routes: this.routes.length, components: this.components.length, collections, indexedAt: this.indexedAt };
  }

  close(): void {
    this.watcher?.close();
    this.db.close();
  }
}
