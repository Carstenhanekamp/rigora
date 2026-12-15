import { exampleNames, packageManager } from "@rigora/adapters";
import { slugOf, writeText } from "@rigora/core";
import type { InstallStep, PackagesOverview, RecipeChange, RecipeStatus, Route } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { oneLine } from "./taskPrompt.ts";
import { basename, dirname, join, sep } from "node:path";
import llmsTxt from "../../../recipes/llms-txt.json" with { type: "json" };
import playwright from "../../../recipes/playwright.json" with { type: "json" };
import rybbit from "../../../recipes/rybbit.json" with { type: "json" };
import sitemapRobots from "../../../recipes/sitemap-robots.json" with { type: "json" };

// Pakketten (plan 0022, decision 0023): recipes are data; what they change is shown first and applied only on a click.

export interface Recipe {
  id: string;
  name: string;
  category: string;
  detect?: { packages?: string[]; files?: string[]; routes?: string[] };
  packages?: string[];
  devPackages?: string[];
  scripts?: Record<string, string>;
  files?: { path: string; lines: string[] }[];
  append?: { path: string; lines: string[] }[];
  env?: string[];
  exec?: string[][]; // a bin of the recipe's packages with its arguments, run with the package manager after the install
  manual?: string[];
  steps?: string[]; // what it does, in words (Bekijk recept)
  file?: string; // set by projectRecipes: a recipe of the project itself
}

// Bare names only, no version ranges: nothing in them a shell (Windows .cmd shims) could read.
const PACKAGE = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/;
const strings = (v: unknown, ok = (_: string) => true) => v === undefined || (Array.isArray(v) && v.every((s) => typeof s === "string" && ok(s)));
// Checked when a recipe is loaded, so a bad path refuses that recipe only; checked again after the placeholders are filled in.
const pathOk = (p: string, own = false) => {
  try {
    return !!safePath(p.replace(/\{\{src\}\}/g, ""), own);
  } catch {
    return false;
  }
};
const blocks = (v: unknown, own: boolean) => v === undefined || (Array.isArray(v) && v.every((b) => typeof b?.path === "string" && pathOk(b.path, own) && strings(b.lines)));

// own: a recipe of the project, which may not write files that make tools run code (decision 0067).
export function checkRecipe(r: any, own = false): Recipe {
  const o = r && typeof r === "object" && !Array.isArray(r) ? r : {};
  const bad = Object.entries({
    id: typeof o.id === "string" && /^[a-z0-9-]+$/.test(o.id),
    name: typeof o.name === "string" && o.name.trim() !== "",
    category: typeof o.category === "string",
    detect: strings(o.detect?.packages) && strings(o.detect?.files, pathOk) && strings(o.detect?.routes),
    packages: strings(o.packages, (s) => PACKAGE.test(s)),
    devPackages: strings(o.devPackages, (s) => PACKAGE.test(s)),
    scripts: o.scripts === undefined || (typeof o.scripts === "object" && Object.entries(o.scripts).every(([k, v]) => /^[\w:-]+$/.test(k) && typeof v === "string")),
    files: blocks(o.files, own),
    append: blocks(o.append, own),
    env: strings(o.env, (s) => /^[A-Z][A-Z0-9_]*$/.test(s)),
    exec: o.exec === undefined || (Array.isArray(o.exec) && o.exec.every((c: unknown) => Array.isArray(c) && c.length > 0 && strings(c, (a) => /^[\w@.:=/-]+$/.test(a)))),
    manual: strings(o.manual),
    steps: strings(o.steps),
  }).find(([, ok]) => !ok)?.[0];
  if (bad) throw new Error(`Recept ${typeof o.id === "string" ? o.id : "?"} is ongeldig: ${bad}`);
  return r;
}

export const RECIPES: Recipe[] = [sitemapRobots, llmsTxt, playwright, rybbit].map((r) => checkRecipe(r));

export type Refused = PackagesOverview["refused"][number];
const builtIn = (id: string, name: string) => RECIPES.find((b) => b.id === id || b.name.toLowerCase() === name.trim().toLowerCase());

// Recipes of the project itself (decision 0067): anyone who can push can add one, so no exec or scripts, and Rigora's own win.
export async function projectRecipes(root: string): Promise<{ recipes: Recipe[]; refused: Refused[] }> {
  const names = await readdir(join(root, ".rigora", "recipes")).catch((e) => (e.code === "ENOENT" || e.code === "ENOTDIR" ? [] : Promise.reject(e)));
  const recipes: Recipe[] = [];
  const refused: Refused[] = [];
  for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
    const file = `.rigora/recipes/${name}`;
    try {
      if (!(await inside(root, file))) throw new Error("wijst naar een map buiten het project");
      const r = checkRecipe(JSON.parse(await readFile(at(root, file), "utf8")), true);
      if (r.exec || r.scripts) throw new Error("exec en scripts zijn niet toegestaan in een eigen recept");
      const same = builtIn(r.id, r.name);
      if (same) throw new Error(`Rigora heeft al het recept ${same.name}; dat gaat voor`);
      if (recipes.some((x) => x.id === r.id)) throw new Error(`id ${r.id} staat al in een ander bestand`);
      recipes.push({ ...r, file });
    } catch (e) {
      refused.push({ file, reason: (e as Error).message });
    }
  }
  return { recipes, refused };
}

// Eigen recept toevoegen: a starter file the user fills in in the editor. Never over an existing file.
export async function addRecipe(root: string, input: { name?: unknown; category?: unknown; steps?: unknown }): Promise<string> {
  const name = String(input.name ?? "").trim();
  const category = String(input.category ?? "").trim();
  const steps = Array.isArray(input.steps) ? input.steps.map(String).map((s) => s.trim()).filter(Boolean) : [];
  const id = slugOf(name);
  if (!id || !category) throw new Error("Geef het recept een naam en een categorie");
  const same = builtIn(id, name);
  if (same) throw new Error(`Rigora heeft al het recept ${same.name}`);
  const file = `.rigora/recipes/${id}.json`;
  await mustBeInside(root, file);
  const recipe = checkRecipe({ id, name, category, steps, detect: { files: [] }, files: [], packages: [], devPackages: [], manual: [] });
  await writeText(at(root, file), JSON.stringify(recipe, null, 2) + "\n", true).catch((e) => Promise.reject(e.code === "EEXIST" ? new Error(`${file} bestaat al`) : e));
  return file;
}

// Relative with forward slashes, no "..", nothing in .git or node_modules, and no env file other than .env.example.
// Segments are compared as the file system sees them: case-insensitive (APFS, NTFS) and without trailing dots (Windows),
// so .Git/config or .git./config cannot reach .git/config.
function safePath(p: string, own = false): string {
  const parts = p.split("/").map((s) => s.toLowerCase().replace(/[. ]+$/, ""));
  const refused =
    !/^[\w@.()[\]-]+(\/[\w@.()[\]-]+)*$/.test(p) ||
    parts.some((s, i) => s === "" || s === ".git" || s === "node_modules" || (s.startsWith(".env") && s !== ".env.example") || (own && ownRefused(s)));
  if (refused) throw new Error(`Pad niet toegestaan: ${p}`);
  return p;
}
// Files through which a package manager, git hook, editor or AI tool runs code: not from a project recipe.
const ownRefused = (s: string) =>
  [".npmrc", ".yarn", ".husky", ".claude", ".cursor", ".mcp.json", "package.json", "pnpm-workspace.yaml", "bunfig.toml", ".vscode", ".idea", ".devcontainer", "lefthook.yml", ".gitlab-ci.yml", ".github"].includes(s) || s.startsWith(".yarnrc") || s.startsWith(".pnpmfile.");
const at = (root: string, path: string) => join(root, ...path.split("/"));
// Only a missing file counts as empty; any other read error fails, so the file is never rewritten from nothing.
const read = (file: string) => readFile(file, "utf8").catch((e) => (e.code === "ENOENT" ? undefined : Promise.reject(e)));
const eolOf = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");
// The path, or the nearest folder of it that exists, resolved through links, must lie inside the project:
// a linked folder (app -> /tmp/x) must not make Rigora read or write elsewhere.
async function inside(root: string, path: string): Promise<boolean> {
  const base = await realpath(root);
  for (let p = at(root, path); ; p = dirname(p)) {
    const real = await realpath(p).catch((e) => (e.code === "ENOENT" ? undefined : Promise.reject(e)));
    // Never into .git, however the path is spelled or linked.
    const git = join(base, ".git");
    if (real !== undefined) return (real === base || real.startsWith(base + sep)) && real !== git && !real.startsWith(git + sep);
    if (dirname(p) === p) return false;
  }
}
const mustBeInside = async (root: string, path: string) => {
  if (!(await inside(root, path))) throw new Error(`${path} wijst naar een map buiten het project of in .git; niets geschreven`);
};
type Pm = PackagesOverview["packageManager"];

// {{src}}, {{name}}, {{routes}} (static pages as a JSON array), {{routeLinks}} (the same as a Markdown list) and {{devCommand}}.
function varsOf(root: string, pkg: Record<string, any>, routes: Route[], pm: Pm): Record<string, string> {
  const pages = [...new Set(routes.filter((r) => r.kind === "page" && !r.path.includes("[")).map((r) => r.path))].sort();
  return {
    src: existsSync(join(root, "src", "app")) ? "src/" : "",
    name: typeof pkg.name === "string" && pkg.name ? pkg.name : basename(root),
    routes: JSON.stringify(pages),
    routeLinks: pages.map((p) => `- [${p}](${p})`).join("\n"),
    devCommand: pm === "npm" || pm === "bun" ? `${pm} run dev` : `${pm} dev`,
  };
}

const execCommand = (pm: Pm, command: string[]) => ({ pnpm: ["pnpm", "exec"], npm: ["npx"], yarn: ["yarn"], bun: ["bunx"] })[pm].concat(command);
const addCommand = (pm: Pm, dev: boolean, names: string[]) => (pm === "npm" ? ["npm", "install", ...(dev ? ["--save-dev"] : [])] : [pm, "add", ...(dev ? [pm === "pnpm" ? "--save-dev" : "--dev"] : [])]).concat(names);

async function plan(root: string, r: Recipe, pkg: Record<string, any>, deps: Record<string, unknown>, fill: (s: string) => string, pm: Pm): Promise<RecipeChange[]> {
  const changes: RecipeChange[] = [];
  for (const f of r.files ?? []) {
    const path = safePath(fill(f.path), !!r.file);
    changes.push(existsSync(at(root, path)) ? { kind: "keep", path } : { kind: "create", path, text: f.lines.map(fill).join("\n") + "\n" });
  }
  const append = [...(r.append ?? []).map((a) => ({ path: a.path, lines: a.lines })), ...(r.env?.length ? [{ path: ".env.example", lines: r.env.map((n) => `${n}=`) }] : [])];
  for (const a of append) {
    const path = safePath(fill(a.path), !!r.file);
    const text = (await inside(root, path)) ? ((await read(at(root, path))) ?? "") : "";
    const have = new Set([...text.split(/\r?\n/).map((l) => l.trim()), ...exampleNames(text).map((n) => `${n}=`)]);
    const lines = a.lines.map(fill).filter((l) => !have.has(l.trim()));
    if (lines.length) changes.push({ kind: "append", path, lines });
  }
  for (const [name, command] of Object.entries(r.scripts ?? {})) if (!(name in (pkg.scripts ?? {}))) changes.push({ kind: "script", name, command });
  for (const [list, dev] of [[r.packages, false], [r.devPackages, true]] as const) {
    const missing = (list ?? []).filter((n) => !(n in deps));
    if (missing.length) changes.push({ kind: "install", command: addCommand(pm, dev, missing) });
  }
  for (const command of r.exec ?? []) changes.push({ kind: "exec", command: execCommand(pm, command) });
  for (const text of r.manual ?? []) changes.push({ kind: "manual", text });
  return changes;
}

// Without recipes: Rigora's own and the project's.
export async function readPackages(root: string, routes: Route[] = [], recipes?: Recipe[]): Promise<PackagesOverview> {
  const text = await read(join(root, "package.json"));
  if (text === undefined) throw new Error("Geen package.json in dit project");
  const pkg = JSON.parse(text);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const pm = packageManager(root) as Pm;
  const vars = varsOf(root, pkg, routes, pm);
  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);
  const own = recipes ? { recipes: [], refused: [] } : await projectRecipes(root);
  const refused = [...own.refused];
  const statuses = await Promise.all(
    [...(recipes ?? RECIPES), ...own.recipes].map((r) =>
      status(r).catch((e) => {
        if (!r.file) throw e; // Rigora's own: a bug, not a bad file
        refused.push({ file: r.file, reason: (e as Error).message }); // one bad project recipe (a path that fails once filled in) leaves the rest
        return undefined;
      }),
    ),
  );
  return { packageManager: pm, refused: refused.sort((x, y) => x.file.localeCompare(y.file)), recipes: statuses.filter((r) => r !== undefined) };

  async function status(r: Recipe): Promise<RecipeStatus> {
    const d = r.detect ?? {};
    const files = await Promise.all((d.files ?? []).map(async (f) => (existsSync(at(root, safePath(fill(f)))) && (await inside(root, fill(f))) ? fill(f) : undefined)));
    // A recipe package that is missing (its install failed) keeps the recipe installable, so a retry finishes it.
    const complete = [...(r.packages ?? []), ...(r.devPackages ?? [])].every((n) => n in deps);
    const found = complete ? (d.packages?.find((p) => p in deps) ?? files.find((f) => f) ?? d.routes?.find((p) => routes.some((x) => x.path === p))) : undefined;
    const changes = found ? [] : await plan(root, r, pkg, deps, fill, pm);
    const key = createHash("sha256").update(JSON.stringify(changes)).digest("hex").slice(0, 16);
    const detail = {
      steps: r.steps ?? [],
      files: (r.files ?? []).map((f) => ({ path: fill(f.path), text: f.lines.map(fill).join("\n") + "\n" })),
      append: [...(r.append ?? []).map((a) => ({ path: fill(a.path), lines: a.lines.map(fill) })), ...(r.env?.length ? [{ path: ".env.example", lines: r.env.map((n) => `${n}=`) }] : [])],
      packages: [...(r.packages ?? []), ...(r.devPackages ?? []).map((n) => `${n} (dev)`)],
      commands: [...Object.entries(r.scripts ?? {}).map(([k, v]) => `script ${k}: ${v}`), ...(r.exec ?? []).map((c) => execCommand(pm, c).join(" "))],
      manual: r.manual ?? [],
    };
    return { id: r.id, name: r.name, category: r.category, installed: !!found, ...(found ? { found } : {}), env: r.env ?? [], changes, key, ...(r.file ? { file: r.file } : {}), detail };
  }
}

export type Install = (command: string[], cwd: string) => Promise<{ code: number; output: string }>;
// Windows: pnpm, yarn and npm are .cmd shims that need a shell; the command holds only checked package names.
const liveInstall: Install = ([bin, ...args], cwd) =>
  new Promise((resolve) =>
    execFile(bin, args, { cwd, timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32", env: { ...process.env, FORCE_COLOR: "0" } }, (error, stdout, stderr) =>
      resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, output: error && !stdout && !stderr ? error.message : `${stdout}\n${stderr}` }),
    ),
  );

async function runOk(run: Install, command: string[], root: string) {
  const { code, output } = await run(command, root);
  if (code !== 0) throw new Error(/ENOENT/.test(output) ? `${command[0]} niet gevonden` : output.replace(/\u001b\[[0-9;]*m/g, "").trim().split("\n").slice(-5).join("\n").slice(-600));
}
const execStep = (run: Install, command: string[], root: string) =>
  runOk(run, command, root).then(
    (): InstallStep => ({ label: command.join(" "), state: "done", detail: "klaar" }),
    (e): InstallStep => ({ label: command.join(" "), state: "error", detail: (e as Error).message, retry: true }),
  );

// Opnieuw after a failed exec step: runs the recipe's exec commands again, only once its packages are in.
export async function retryExec(root: string, id: string, run: Install = liveInstall): Promise<InstallStep[]> {
  const r = RECIPES.find((x) => x.id === id);
  if (!r?.exec?.length) throw new Error(`Onbekend recept: ${id}`);
  const pkg = JSON.parse((await read(join(root, "package.json"))) ?? "{}");
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (![...(r.packages ?? []), ...(r.devPackages ?? [])].every((n) => n in deps)) throw new Error(`Installeer ${r.name} eerst`);
  const pm = packageManager(root) as Pm;
  const steps: InstallStep[] = [];
  for (const command of r.exec) steps.push(await execStep(run, execCommand(pm, command), root));
  return steps;
}

// Applies exactly the changes the user saw (same key); nothing is committed.
export async function installRecipe(root: string, id: string, key: string, routes: Route[] = [], run: Install = liveInstall): Promise<InstallStep[]> {
  const r = (await readPackages(root, routes)).recipes.find((x) => x.id === id);
  if (!r) throw new Error(`Onbekend recept: ${id}`);
  if (r.installed) throw new Error(`${r.name} is al geïnstalleerd`);
  if (r.key !== key) throw new Error("Het project is intussen gewijzigd. Bekijk de stappen opnieuw.");
  const steps: InstallStep[] = [];
  let installFailed = false; // the tools to exec would be missing
  const step = async (label: string, detail: string, work: () => Promise<unknown>) =>
    steps.push(await work().then((): InstallStep => ({ label, state: "done", detail }), (e): InstallStep => ({ label, state: "error", detail: (e as Error).message })));
  for (const c of r.changes) {
    if (c.kind === "create")
      await step(c.path, "gemaakt", async () => {
        await mustBeInside(root, c.path);
        await writeText(at(root, c.path), c.text, true); // exclusive: never over a file made meanwhile
      });
    else if (c.kind === "keep") steps.push({ label: c.path, state: "skipped", detail: "bestaat al, niet gewijzigd" });
    else if (c.kind === "append")
      await step(c.path, `${c.lines.length} ${c.lines.length === 1 ? "regel" : "regels"} toegevoegd`, async () => {
        await mustBeInside(root, c.path);
        const text = (await read(at(root, c.path))) ?? "";
        const eol = eolOf(text);
        await writeText(at(root, c.path), text + (text && !text.endsWith("\n") ? eol : "") + c.lines.join(eol) + eol);
      });
    else if (c.kind === "script")
      await step("package.json", `script ${c.name} toegevoegd`, async () => {
        const text = (await read(join(root, "package.json")))!;
        const pkg = JSON.parse(text);
        pkg.scripts = { ...pkg.scripts, [c.name]: pkg.scripts?.[c.name] ?? c.command };
        const eol = eolOf(text);
        await writeText(join(root, "package.json"), JSON.stringify(pkg, null, /^[ \t]+(?=")/m.exec(text)?.[0] ?? 2).split("\n").join(eol) + eol);
      });
    else if (c.kind === "install") {
      await step(c.command.join(" "), "pakketten geïnstalleerd", () => runOk(run, c.command, root));
      installFailed ||= steps[steps.length - 1].state === "error";
    } else if (c.kind === "exec") {
      if (installFailed) steps.push({ label: c.command.join(" "), state: "skipped", detail: "pakketten niet geïnstalleerd" });
      else steps.push(await execStep(run, c.command, root));
    } else steps.push({ label: "Zelf doen", state: "manual", detail: c.text });
  }
  return steps;
}

const changeLine = (c: RecipeChange) =>
  c.kind === "create" ? `create ${c.path}` : c.kind === "keep" ? `keep ${c.path} (exists)` : c.kind === "append" ? `append to ${c.path}: ${c.lines.join(", ")}` : c.kind === "script" ? `add script ${c.name}: ${c.command}` : c.kind === "install" || c.kind === "exec" ? `run ${c.command.join(" ")}` : `by hand: ${c.text}`;

// Project recipes are repository text: no control characters or line breaks that could pose as more of the answer.

// Without an id: a summary and one line per recipe. With one: what installing it would change.
export function formatPackages(o: PackagesOverview, id?: string): string {
  if (id) {
    const r = o.recipes.find((x) => x.id === id);
    if (!r) throw new Error(`No recipe ${id}. Call without an id for the list.`);
    const from = r.file ? `, from the project (${r.file})` : "";
    if (r.installed) return oneLine(`${r.name}${from}: installed (${r.found}).`);
    return [`${r.name} (${r.category}${from}) would:`, ...r.changes.map((c) => `- ${changeLine(c)}`), "Installing is a click in Rigora's Pakketten screen."].map(oneLine).join("\n");
  }
  const width = Math.max(...o.recipes.map((r) => r.id.length));
  const own = o.recipes.filter((r) => r.file).length;
  return [
    `${o.recipes.length} recipes${own ? ` (${own} from the project)` : ""} · ${o.recipes.filter((r) => r.installed).length} installed · ${o.packageManager}`,
    ...o.recipes.map((r) => `${(r.installed ? "installed" : "available").padEnd(10)}${r.id.padEnd(width + 2)}${r.name} (${r.category})${r.file ? " · project" : ""}${r.installed ? ` · ${r.found}` : ""}`),
    ...o.refused.map((x) => `refused   ${x.file}: ${x.reason}`),
  ]
    .map(oneLine)
    .join("\n");
}
