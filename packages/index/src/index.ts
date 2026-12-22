import type { Collection, Component, ComponentInfo, DataPath, IndexedFile, IndexSummary, Issue, PathEdge, PathGap, PreviewStatus, Route, Structure, StructureMap } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import ignore, { type Ignore } from "ignore";
import { parseFile, routeOf } from "./parse.ts";
import { buildComponents } from "./components.ts";
import { allCollections, buildStructure } from "./structure.ts";
import { payloadIssues } from "./payloadChecks.ts";
import { dataGraph, type DataGraph } from "./paths.ts";

export { parseFile, routeOf };
export { dataGraph, sectionOf, type DataGraph } from "./paths.ts";
export { buildStructure, matchesRoute, resolveImport } from "./structure.ts";
export { buildComponents } from "./components.ts";
export { payloadIssues } from "./payloadChecks.ts";
export { accessOf, diffTables, parsePrisma, parseSupabase, payloadTables, payloadTablesOf } from "./datamodel.ts";

// Bump when parseFile's output changes, so old cache rows are thrown away.
const SCHEMA = 16;
const sourceFile = /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/;
const skipDirs = new Set(["node_modules", "dist", "build", "out", "coverage", "target"]);
// Hidden folders (.git, .next, .claude/worktrees, ...) and the folders above are never app source.
// Folders with their own .git (nested repos, git worktrees) are skipped in walk().
const skipped = (name: string) => name.startsWith(".") || skipDirs.has(name);
// A folder that is an app of its own (a sandbox, an example site), not a plugin or a package.json with "type" only.
// shortcut: decided per full walk; adding or removing these files is seen at the next walk, not by the watcher.
const appMarkers = ["next.config.js", "next.config.mjs", "next.config.ts", "vite.config.ts", "vite.config.js", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"];
const standaloneApp = (dir: string) => existsSync(join(dir, "package.json")) && appMarkers.some((m) => existsSync(join(dir, m)));

// Decision 0006: the OS cache folder, not the user's repo.
export function cacheDir(): string {
  if (process.env.RIGORA_CACHE_DIR) return process.env.RIGORA_CACHE_DIR; // tests and CI
  if (process.platform === "darwin") return join(homedir(), "Library", "Caches", "rigora");
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "rigora", "cache");
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "rigora");
}

// Plan 0018: the last live-preview outcome per component (`file#Name`), written by the app, read by `rigora mcp`.
export const previewsFile = (root: string) => join(cacheDir(), `previews-${createHash("sha256").update(resolve(root)).digest("hex").slice(0, 16)}.json`);
export function readPreviews(root: string): Record<string, PreviewStatus> {
  try {
    return JSON.parse(readFileSync(previewsFile(root), "utf8"));
  } catch {
    return {};
  }
}

export class ProjectIndex {
  readonly root: string;
  indexedAt = 0;
  private changedAt = 0;
  parsed = 0; // files parsed by the last update
  private files = new Map<string, IndexedFile>();
  private db: DatabaseSync;
  private ig: Ignore;
  // Folders with their own package.json in a project that is not a monorepo: separate apps (sandboxes, examples).
  private nested: string[] = [];
  private running?: Promise<void>;
  private again = false;
  private watchers = new Map<string, FSWatcher>(); // by folder, "" is the root
  private dirs = new Set<string>(); // folders the last walk went through
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(root: string, dir = cacheDir()) {
    this.root = resolve(root);
    mkdirSync(dir, { recursive: true });
    const name = createHash("sha256").update(this.root).digest("hex").slice(0, 16);
    // The app and `rigora mcp` share this file: wait for the other writer instead of failing.
    this.db = new DatabaseSync(join(dir, `index-${name}.db`), { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);");
    const version = this.db.prepare("SELECT value FROM meta WHERE key = 'schema'").get()?.value;
    if (version !== String(SCHEMA)) {
      this.db.exec("DROP TABLE IF EXISTS files");
      this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('schema', ?)").run(String(SCHEMA));
    }
    this.db.exec("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, mtime_ms REAL, size INTEGER, data TEXT)");
    this.ig = this.readIgnore();
  }

  // shortcut: only the root .gitignore; nested ones are not read yet.
  private readIgnore(): Ignore {
    const ig = ignore();
    try {
      ig.add(readFileSync(join(this.root, ".gitignore"), "utf8"));
    } catch {}
    return ig;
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
    let changedAt = 0;
    const rows = new Map<string, { mtime_ms: number; size: number }>();
    for (const r of this.db.prepare("SELECT path, mtime_ms, size FROM files").all() as any[]) rows.set(r.path, r);
    const seen = new Set<string>();
    const changed: [string, number, number, string][] = [];
    const cached = this.db.prepare("SELECT data FROM files WHERE path = ?");
    this.dirs = new Set([""]);
    this.nested = [];
    for (const abs of await this.walk(this.root)) {
      const path = relative(this.root, abs).split(sep).join("/");
      let st;
      try {
        st = await stat(abs);
      } catch {
        continue; // removed while walking
      }
      seen.add(path);
      changedAt = Math.max(changedAt, st.mtimeMs);
      const row = rows.get(path);
      if (row && row.mtime_ms === st.mtimeMs && row.size === st.size) {
        if (this.files.has(path)) continue;
        const hit = cached.get(path) as { data: string } | undefined; // the other process may have just removed it
        if (hit) {
          this.files.set(path, JSON.parse(hit.data));
          continue;
        }
      }
      const data = parseFile(path, await readFile(abs, "utf8"));
      this.parsed++;
      this.files.set(path, data);
      changed.push([path, st.mtimeMs, st.size, JSON.stringify(data)]);
    }
    // One short write at the end: no lock held across the awaits above, none when nothing changed.
    const removed = [...rows.keys()].filter((path) => !seen.has(path));
    if (changed.length || removed.length) this.write(changed, removed);
    for (const path of this.files.keys()) if (!seen.has(path)) this.files.delete(path);
    this.changedAt = changedAt;
    this.indexedAt = Date.now();
  }

  private write(changed: [string, number, number, string][], removed: string[]): void {
    const upsert = this.db.prepare("INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?)");
    const remove = this.db.prepare("DELETE FROM files WHERE path = ?");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of changed) upsert.run(...row);
      for (const path of removed) remove.run(path);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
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
        if (skipped(e.name) || this.ig.ignores(rel + "/") || existsSync(join(abs, ".git"))) continue;
        if (!this.monorepo() && standaloneApp(abs)) this.nested.push(rel + "/");
        else {
          this.dirs.add(rel);
          await this.walk(abs, out);
        }
      } else if (e.isFile() && sourceFile.test(e.name) && !e.name.endsWith(".d.ts") && !this.ig.ignores(rel)) out.push(abs);
    }
    return out;
  }

  // Decision 0005: fs.watch in this process. Any change re-runs update(), which only parses changed files.
  // shortcut: a full stat sweep per change; fine for thousands of files, revisit for very large repos.
  watch(onChange: () => void, onError: (error: Error) => void = () => {}): void {
    const listener = (base: string) => (_event: string, filename: string | Buffer | null) => {
      const rel = [base, String(filename ?? "").split(sep).join("/")].filter(Boolean).join("/");
      if (rel === ".gitignore") this.ig = this.readIgnore();
      if (rel.split("/").slice(0, -1).some(skipped) || (rel && this.ig.ignores(rel)) || this.nested.some((n) => rel.startsWith(n))) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.update().then(() => (this.watchDirs(listener, onError), onChange()), onError), 50);
    };
    this.watchDirs(listener, onError);
  }

  // Linux has no native recursive fs.watch, and Node's fallback watches node_modules and .git too,
  // so there each walked folder gets its own watcher, kept in step with the walk.
  private watchDirs(listener: (base: string) => (event: string, filename: string | Buffer | null) => void, onError: (error: Error) => void): void {
    if (this.closed) return;
    const linux = process.platform === "linux";
    const dirs = linux ? this.dirs : new Set([""]);
    for (const rel of dirs) {
      if (this.watchers.has(rel)) continue;
      try {
        const w = watch(join(this.root, ...rel.split("/")), { recursive: !linux }, listener(rel));
        w.on("error", (error) => (rel ? (w.close(), this.watchers.delete(rel)) : onError(error))); // a removed subfolder is no failure
        this.watchers.set(rel, w);
      } catch (error) {
        if (!rel) throw error;
      }
    }
    for (const [rel, w] of this.watchers) if (!dirs.has(rel)) w.close(), this.watchers.delete(rel);
  }

  get routes(): Route[] {
    return [...this.files.values()].flatMap((f) => routeOf(f) ?? []).sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  }

  get components(): Component[] {
    return [...this.files.values()].flatMap((f) => f.components).sort((a, b) => a.name.localeCompare(b.name));
  }

  // Plan 0063: Payload's rules on the files with a collection or buildConfig, read again on every call (a few files).
  // The list is taken before the first await, so a caller may close the index right after calling.
  payloadIssues(): Promise<Issue[]> {
    const paths = [...this.files.values()].filter((f) => f.collections.length || f.named.payload?.includes("buildConfig")).map((f) => f.path);
    return Promise.all(paths.map((p) => readFile(join(this.root, ...p.split("/")), "utf8").then((text) => payloadIssues(p, text)).catch(() => []))).then((l) => l.flat()); // one bad file never breaks Issues
  }

  get collections(): Collection[] {
    return allCollections([...this.files.values()]);
  }


  structure(): Structure {
    return buildStructure([...this.files.values()], this.tsconfig());
  }

  // Plan 0067. With route and target (a collection slug or an API route path): the paths between them, shortest
  // first, at most 6 (`more` when there are others), and the page's gaps. With collection (a slug or an API route
  // path) alone: every page and API route that reaches it, with its shortest path.
  paths(query: { route: string; target: string }): { paths: DataPath[]; more: boolean; gaps: PathGap[] };
  paths(query: { collection: string }): { upstream: { route: string; path: DataPath }[] };
  paths(query: { route: string; target: string } | { collection: string }) {
    const graph = this.dataGraph();
    if ("collection" in query) return { upstream: graph.upstream(query.collection) };
    return { ...graph.pathsBetween(query.route, query.target), gaps: graph.gapsOf(query.route) };
  }

  // Plan 0067: what the index sees on a route's files but cannot follow (Not traced).
  gaps(route: string): PathGap[] {
    return this.dataGraph().gapsOf(route);
  }

  // Plan 0067: the edges of a route's Structure graph and what it reaches. Node keys as Structure.tsx draws them:
  // the route itself as `page:<path>` (`api:<path>` for an API route), `c:<file>#<Name>` for a direct component,
  // `api:<path>` for an API route it reaches and `col:<slug>` for a collection.
  graph(route: string): { edges: PathEdge[]; reaches: { apis: string[]; collections: string[] } } {
    const graph = this.dataGraph();
    const found = graph.findRoute(route);
    return { edges: graph.graphEdges(route), reaches: found ? graph.reaches(found) : { apis: [], collections: [] } };
  }

  // Plan 0067, part B: the whole app as sections, API routes and collections, with the lines between them. Cached
  // with the hop graph until the next index update.
  map(): StructureMap {
    return this.dataGraph().map();
  }

  // One hop graph per index state: paths(), graph() and the screens ask several times between saves.
  private cachedGraph?: { at: number; graph: DataGraph };
  private dataGraph(): DataGraph {
    if (this.cachedGraph?.at !== this.indexedAt) this.cachedGraph = { at: this.indexedAt, graph: dataGraph([...this.files.values()], this.tsconfig()) };
    return this.cachedGraph.graph;
  }

  componentInfo(): ComponentInfo[] {
    const tsconfig = this.tsconfig();
    return buildComponents([...this.files.values()], buildStructure([...this.files.values()], tsconfig), tsconfig);
  }

  private monorepo(): boolean {
    return (this.isMonorepo ??= this.readMonorepo());
  }

  private isMonorepo?: boolean;

  private readMonorepo(): boolean {
    if (existsSync(join(this.root, "pnpm-workspace.yaml"))) return true;
    try {
      return "workspaces" in JSON.parse(readFileSync(join(this.root, "package.json"), "utf8"));
    } catch {
      return false;
    }
  }

  private tsconfig(): string | undefined {
    try {
      return readFileSync(join(this.root, "tsconfig.json"), "utf8");
    } catch {
      return undefined;
    }
  }

  summary(): IndexSummary {
    const collections = this.collections.filter((c) => !c.global).length;
    const routes = this.routes;
    const count = (kind: Route["kind"]) => routes.filter((r) => r.kind === kind).length;
    return { files: this.files.size, routes: routes.length, pages: count("page"), api: count("api"), components: this.components.length, collections, indexedAt: this.indexedAt, ...(this.changedAt ? { changedAt: this.changedAt } : {}) };
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    for (const w of this.watchers.values()) w.close();
    this.db.close();
  }
}
