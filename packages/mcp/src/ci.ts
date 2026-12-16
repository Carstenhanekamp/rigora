import { installOf, packageManager } from "@rigora/adapters";
import { writeText } from "@rigora/core";
import type { WorkflowOverview } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { readSteps } from "./skills.ts";
import { stepOfSkill } from "./skillText.ts";
import { git } from "./verifyTask.ts";

// The CI file (plan 0047): GitHub runs the project's own check scripts of Checken and Testen on every pull request.

export const CI_PATH = [".github", "workflows", "rigora.yml"];
const MARK = "# Made by Rigora";
const SAFE = /^\w[\w:.-]*$/; // no leading dash (read as an option), no spaces or shell characters
const q = JSON.stringify; // a JSON string is a valid double-quoted YAML scalar

export type CiInput = {
  pm: string; // from the lockfile: pnpm, yarn, bun or npm
  files: string[]; // which of package-lock.json, .nvmrc and .yarnrc.yml exist
  pkg: { scripts?: Record<string, unknown>; engines?: { node?: unknown }; packageManager?: unknown };
  scripts: string[]; // the selected check scripts, in step order
  branch: string; // the default branch
};

// The scripts that end up in the file: in package.json, with a safe name, once each.
export const ciScripts = (i: CiInput) => [...new Set(i.scripts)].filter((s) => SAFE.test(s) && Object.hasOwn(i.pkg.scripts ?? {}, s));

export function ciYaml(i: CiInput): string {
  const pmField = typeof i.pkg.packageManager === "string" ? i.pkg.packageManager : "";
  // A version range only: the value lands in the workflow, so no `${{ }}` expressions.
  const engines = typeof i.pkg.engines?.node === "string" && /^[\w.*^~<>=| -]+$/.test(i.pkg.engines.node) ? i.pkg.engines.node : undefined;
  const berry = i.files.includes(".yarnrc.yml") || Number(/^yarn@(\d+)/.exec(pmField)?.[1] ?? 1) >= 2;
  const node = i.files.includes(".nvmrc") ? ["node-version-file: .nvmrc"] : [`node-version: ${engines ? q(engines) : 22}`];
  // shortcut: without a packageManager field pnpm 10 is assumed; read the lockfile's version when an older pnpm project needs it.
  const before = i.pm === "pnpm" ? ["- uses: pnpm/action-setup@v4", ...(pmField.startsWith("pnpm@") ? [] : ["  with:", "    version: 10"])] : i.pm === "bun" ? ["- uses: oven-sh/setup-bun@v2"] : [];
  // Node 25+ no longer ships corepack.
  const after = i.pm === "yarn" && berry ? ["- run: npm i -g corepack && corepack enable"] : [];
  const install = installOf(i.pm, berry, i.files.includes("package-lock.json"));
  const steps = ["- uses: actions/checkout@v4", ...before, "- uses: actions/setup-node@v4", "  with:", ...node.map((l) => `    ${l}`), ...after, `- run: ${install}`, ...ciScripts(i).map((s) => `- run: ${q(`${i.pm} run ${s}`)}`)];
  return [
    MARK,
    "# From the checks of the Checken and Testen steps in .claude/skills. Rigora rewrites this file; change the steps instead.",
    "name: rigora",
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
    "    steps:",
    ...steps.map((l) => `      ${l}`),
    "",
  ].join("\n");
}

// The script checks of the active Checken and Testen steps, from the skills.
async function ciInput(root: string, branch: string): Promise<CiInput> {
  const { steps } = await readSteps(root);
  const scripts = steps
    .filter((s) => s.on && [2, 3].includes(stepOfSkill[s.folder.toLowerCase()]))
    .flatMap((s) => s.checks)
    .filter((c) => c.startsWith("script:"))
    .map((c) => c.slice("script:".length));
  const pkg = await readFile(join(root, "package.json"), "utf8").then(JSON.parse, () => ({}));
  const files = ["package-lock.json", ".nvmrc", ".yarnrc.yml"].filter((f) => existsSync(join(root, f)));
  return { pm: packageManager(root), files, pkg: pkg && typeof pkg === "object" ? pkg : {}, scripts, branch };
}

export async function readCi(root: string, branch = "main"): Promise<WorkflowOverview["ci"]> {
  const input = await ciInput(root, branch);
  const yaml = ciScripts(input).length ? ciYaml(input) : undefined;
  const now = await readFile(join(root, ...CI_PATH), "utf8").then((t) => t.replace(/\r\n/g, "\n"), () => undefined);
  const state = now === undefined ? "missing" : now.split("\n")[0] !== MARK ? "foreign" : now === yaml ? "synced" : "differs";
  return { state, ...(yaml ? { yaml } : {}) };
}

// Opslaan: only this one file, only when Rigora made it (or it is not there), and only the YAML the dialog showed. No commit (decision 0016).
export async function writeCi(root: string, branch: string, shown: string): Promise<void> {
  const ci = await readCi(root, branch);
  if (ci.state === "foreign") throw new Error(".github/workflows/rigora.yml is niet door Rigora gemaakt; Rigora overschrijft het niet");
  if (!ci.yaml) throw new Error("De stappen Checken en Testen hebben geen scripts uit package.json");
  if (ci.yaml !== shown) throw new Error("De checks zijn intussen gewijzigd; open het CI-bestand opnieuw");
  // shortcut: GitHub only reads the repository's top folder; write there with a working-directory when projects in a subfolder need CI.
  const prefix = await git(root, ["rev-parse", "--show-prefix"]).then((r) => r.stdout.trim(), () => "");
  if (prefix) throw new Error(`GitHub leest CI-bestanden alleen in de hoofdmap van de repository; dit project staat in ${prefix}`);
  // A cloned repo can ship .github or .github/workflows as a link: never write outside the project.
  for (const d of [".github", join(".github", "workflows")]) if ((await lstat(join(root, d)).catch(() => undefined))?.isSymbolicLink()) throw new Error(`${d} is een link; Rigora schrijft het CI-bestand niet`);
  const file = join(root, ...CI_PATH);
  await mkdir(dirname(file), { recursive: true });
  if (!(await realpath(dirname(file))).startsWith((await realpath(root)) + sep)) throw new Error("Het CI-bestand valt buiten het project");
  await writeText(file, ci.yaml);
}
