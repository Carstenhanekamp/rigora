import { exampleNames, packageManager } from "@rigora/adapters";
import { writeText } from "@rigora/core";
import type { InstallStep, PackagesOverview, RecipeChange, RecipeStatus, Route } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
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
}

// Bare names only, no version ranges: nothing in them a shell (Windows .cmd shims) could read.
const PACKAGE = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/;
const strings = (v: unknown, ok = (_: string) => true) => v === undefined || (Array.isArray(v) && v.every((s) => typeof s === "string" && ok(s)));
const blocks = (v: unknown) => v === undefined || (Array.isArray(v) && v.every((b) => typeof b?.path === "string" && strings(b.lines)));

export function checkRecipe(r: any): Recipe {
  const ok =
    /^[a-z0-9-]+$/.test(r?.id) &&
    typeof r.name === "string" &&
    typeof r.category === "string" &&
    strings(r.detect?.packages) &&
    strings(r.detect?.files) &&
    strings(r.detect?.routes) &&
    strings(r.packages, (s) => PACKAGE.test(s)) &&
    strings(r.devPackages, (s) => PACKAGE.test(s)) &&
    (r.scripts === undefined || Object.entries(r.scripts).every(([k, v]) => /^[\w:-]+$/.test(k) && typeof v === "string")) &&
    blocks(r.files) &&
    blocks(r.append) &&
    strings(r.env, (s) => /^[A-Z][A-Z0-9_]*$/.test(s)) &&
    (r.exec === undefined || (Array.isArray(r.exec) && r.exec.every((c: unknown) => Array.isArray(c) && c.length > 0 && strings(c, (a) => /^[\w@.:=/-]+$/.test(a))))) &&
    strings(r.manual);
  if (!ok) throw new Error(`Recept ${r?.id ?? "?"} is ongeldig`);
  return r;
}

export const RECIPES: Recipe[] = [sitemapRobots, llmsTxt, playwright, rybbit].map(checkRecipe);

// Relative with forward slashes, no "..", nothing in .git, and no env file other than .env.example.
function safePath(p: string): string {
  const parts = p.split("/");
  if (!/^[\w@.()[\]-]+(\/[\w@.()[\]-]+)*$/.test(p) || parts.some((s) => s === ".." || s === ".") || parts[0] === ".git" || /(^|\/)\.env(?!\.example$)/.test(p)) throw new Error(`Pad niet toegestaan: ${p}`);
  return p;
}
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
    if (real !== undefined) return real === base || real.startsWith(base + sep);
    if (dirname(p) === p) return false;
  }
}
const mustBeInside = async (root: string, path: string) => {
  if (!(await inside(root, path))) throw new Error(`${path} wijst naar een map buiten het project; niets geschreven`);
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
    const path = safePath(fill(f.path));
    changes.push(existsSync(at(root, path)) ? { kind: "keep", path } : { kind: "create", path, text: f.lines.map(fill).join("\n") + "\n" });
  }
  const append = [...(r.append ?? []).map((a) => ({ path: a.path, lines: a.lines })), ...(r.env?.length ? [{ path: ".env.example", lines: r.env.map((n) => `${n}=`) }] : [])];
  for (const a of append) {
    const path = safePath(fill(a.path));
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

export async function readPackages(root: string, routes: Route[] = [], recipes = RECIPES): Promise<PackagesOverview> {
  const text = await read(join(root, "package.json"));
  if (text === undefined) throw new Error("Geen package.json in dit project");
  const pkg = JSON.parse(text);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const pm = packageManager(root) as Pm;
  const vars = varsOf(root, pkg, routes, pm);
  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);
  return {
    packageManager: pm,
    recipes: await Promise.all(
      recipes.map(async (r): Promise<RecipeStatus> => {
        const d = r.detect ?? {};
        const files = await Promise.all((d.files ?? []).map(async (f) => (existsSync(at(root, safePath(fill(f)))) && (await inside(root, fill(f))) ? fill(f) : undefined)));
        // A recipe package that is missing (its install failed) keeps the recipe installable, so a retry finishes it.
        const complete = [...(r.packages ?? []), ...(r.devPackages ?? [])].every((n) => n in deps);
        const found = complete ? (d.packages?.find((p) => p in deps) ?? files.find((f) => f) ?? d.routes?.find((p) => routes.some((x) => x.path === p))) : undefined;
        const changes = found ? [] : await plan(root, r, pkg, deps, fill, pm);
        const key = createHash("sha256").update(JSON.stringify(changes)).digest("hex").slice(0, 16);
        return { id: r.id, name: r.name, category: r.category, installed: !!found, ...(found ? { found } : {}), env: r.env ?? [], changes, key };
      }),
    ),
  };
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

// Without an id: a summary and one line per recipe. With one: what installing it would change.
export function formatPackages(o: PackagesOverview, id?: string): string {
  if (id) {
    const r = o.recipes.find((x) => x.id === id);
    if (!r) throw new Error(`No recipe ${id}. Call without an id for the list.`);
    if (r.installed) return `${r.name}: installed (${r.found}).`;
    return [`${r.name} (${r.category}) would:`, ...r.changes.map((c) => `- ${changeLine(c)}`), "Installing is a click in Rigora's Pakketten screen."].join("\n");
  }
  const width = Math.max(...o.recipes.map((r) => r.id.length));
  return [
    `${o.recipes.length} recipes · ${o.recipes.filter((r) => r.installed).length} installed · ${o.packageManager}`,
    ...o.recipes.map((r) => `${(r.installed ? "installed" : "available").padEnd(10)}${r.id.padEnd(width + 2)}${r.name} (${r.category})${r.installed ? ` · ${r.found}` : ""}`),
  ].join("\n");
}
