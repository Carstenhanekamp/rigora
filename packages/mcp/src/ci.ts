import { installOf, packageManager } from "@rigora/adapters";
import { writeText } from "@rigora/core";
import type { WorkflowOverview } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { readSteps } from "./skills.ts";
import { stepOfSkill } from "./skillText.ts";
import { git } from "./verifyTask.ts";

// The CI file (plan 0047): GitHub runs the project's own check scripts of Check and Test on every pull request.

// GitHub only reads the repository's top folder. A project in a subfolder gets a file of its own there (decision 0079), so two apps never share one.
export const ciPath = (folder: string) => [".github", "workflows", folder ? `rigora-${folder.replace(/[^\w.-]+/g, "-")}.yml` : "rigora.yml"];
async function repoOf(root: string): Promise<{ top: string; folder: string }> {
  const folder = await git(root, ["rev-parse", "--show-prefix"]).then((r) => r.stdout.replace(/\/?\r?\n$/, ""), () => ""); // always with /
  return { top: folder ? join(await realpath(root), ...folder.split("/").map(() => "..")) : root, folder };
}
const MARK = "# Made by Rigora";
const COMMENT = "# From the checks of the Check and Test steps in .claude/skills. Rigora rewrites this file; change the steps instead.";
const OLD_COMMENT = "# From the checks of the Checken and Testen steps in .claude/skills. Rigora rewrites this file; change the steps instead."; // before plan 0064
const SAFE = /^\w[\w:.-]*$/; // no leading dash (read as an option), no spaces or shell characters
const q = JSON.stringify; // a JSON string is a valid double-quoted YAML scalar

export type CiInput = {
  pm: string; // from the lockfile: pnpm, yarn, bun or npm
  files: string[]; // which of package-lock.json, .nvmrc and .yarnrc.yml exist
  pkg: { scripts?: Record<string, unknown>; engines?: { node?: unknown }; packageManager?: unknown };
  scripts: string[]; // the selected check scripts, in step order
  branch: string; // the default branch
  folder: string; // of the project in its repository, with /; "" is the top
};

// The scripts that end up in the file: in package.json, with a safe name, once each.
export const ciScripts = (i: CiInput) => [...new Set(i.scripts)].filter((s) => SAFE.test(s) && Object.hasOwn(i.pkg.scripts ?? {}, s));

export function ciYaml(i: CiInput): string {
  const pmField = typeof i.pkg.packageManager === "string" ? i.pkg.packageManager : "";
  // A version range only: the value lands in the workflow, so no `${{ }}` expressions.
  const engines = typeof i.pkg.engines?.node === "string" && /^[\w.*^~<>=| -]+$/.test(i.pkg.engines.node) ? i.pkg.engines.node : undefined;
  const berry = i.files.includes(".yarnrc.yml") || Number(/^yarn@(\d+)/.exec(pmField)?.[1] ?? 1) >= 2;
  // working-directory counts for `run` only; a path given to an action starts at the top of the repository.
  const at = (file: string) => (i.folder ? q(`${i.folder}/${file}`) : file);
  const node = i.files.includes(".nvmrc") ? [`node-version-file: ${at(".nvmrc")}`] : [`node-version: ${engines ? q(engines) : 22}`];
  // shortcut: without a packageManager field pnpm 10 is assumed; read the lockfile's version when an older pnpm project needs it.
  const before = i.pm === "pnpm" ? ["- uses: pnpm/action-setup@v4", ...(!pmField.startsWith("pnpm@") ? ["  with:", "    version: 10"] : i.folder ? ["  with:", `    package_json_file: ${at("package.json")}`] : [])] : i.pm === "bun" ? ["- uses: oven-sh/setup-bun@v2", ...(i.folder && pmField.startsWith("bun@") ? ["  with:", `    bun-version-file: ${at("package.json")}`] : [])] : [];
  // Node 25+ no longer ships corepack.
  const after = i.pm === "yarn" && berry ? ["- run: npm i -g corepack && corepack enable"] : [];
  const install = installOf(i.pm, berry, i.files.includes("package-lock.json"));
  const steps = ["- uses: actions/checkout@v4", ...before, "- uses: actions/setup-node@v4", "  with:", ...node.map((l) => `    ${l}`), ...after, `- run: ${install}`, ...ciScripts(i).map((s) => `- run: ${q(`${i.pm} run ${s}`)}`)];
  return [
    MARK,
    COMMENT,
    `name: ${i.folder ? q(`rigora ${i.folder}`) : "rigora"}`,
    "",
    "on:",
    "  pull_request:",
    "  push:",
    `    branches: [${q(i.branch)}]`,
    "",
    "permissions:",
    "  contents: read",
    "",
    "jobs:",
    "  checks:",
    "    runs-on: ubuntu-latest",
    ...(i.folder ? ["    defaults:", "      run:", `        working-directory: ${q(i.folder)}`] : []),
    "    steps:",
    ...steps.map((l) => `      ${l}`),
    "",
  ].join("\n");
}

// The script checks of the active Check and Test steps, from the skills.
async function ciInput(root: string, branch: string, folder: string): Promise<CiInput> {
  const { steps } = await readSteps(root);
  const scripts = steps
    .filter((s) => s.on && [2, 3].includes(stepOfSkill[s.folder.toLowerCase()]))
    .flatMap((s) => s.checks)
    .filter((c) => c.startsWith("script:"))
    .map((c) => c.slice("script:".length));
  const pkg = await readFile(join(root, "package.json"), "utf8").then(JSON.parse, () => ({}));
  const files = ["package-lock.json", ".nvmrc", ".yarnrc.yml"].filter((f) => existsSync(join(root, f)));
  return { pm: packageManager(root), files, pkg: pkg && typeof pkg === "object" ? pkg : {}, scripts, branch, folder };
}

export async function readCi(root: string, branch = "main"): Promise<WorkflowOverview["ci"]> {
  const { top, folder } = await repoOf(root);
  const input = await ciInput(root, branch, folder);
  // GitHub would run an expression in a folder name.
  const yaml = ciScripts(input).length && !folder.includes("${{") ? ciYaml(input) : undefined;
  const path = ciPath(folder);
  const now = await readFile(join(top, ...path), "utf8").then((t) => t.replace(/\r\n/g, "\n"), () => undefined);
  const state = now === undefined ? "missing" : now.split("\n")[0] !== MARK ? "foreign" : now === yaml || now === yaml?.replace(COMMENT, OLD_COMMENT) ? "synced" : "differs";
  return { state, path: path.join("/"), ...(yaml ? { yaml } : {}) };
}

// Opslaan: only this one file, only when Rigora made it (or it is not there), and only the YAML the dialog showed. No commit (decision 0016).
export async function writeCi(root: string, branch: string, shown: string): Promise<void> {
  const ci = await readCi(root, branch);
  if (ci.state === "foreign") throw new Error(`${ci.path} was not made by Rigora; Rigora does not overwrite it`);
  if (!ci.yaml) throw new Error("The Check and Test steps have no scripts from package.json");
  if (ci.yaml !== shown) throw new Error("The CI file has changed in the meantime; open it again");
  const { top, folder } = await repoOf(root);
  // A cloned repo can ship .github or .github/workflows as a link: never write outside the repository.
  for (const d of [".github", join(".github", "workflows")]) if ((await lstat(join(top, d)).catch(() => undefined))?.isSymbolicLink()) throw new Error(`${d} is a link; Rigora does not write the CI file`);
  const file = join(top, ...ciPath(folder));
  await mkdir(dirname(file), { recursive: true });
  if (!(await realpath(dirname(file))).startsWith((await realpath(top)) + sep)) throw new Error("The CI file is outside the repository");
  await writeText(file, ci.yaml);
}
