import { baseRef, ghRun, packageManager, readGit, runPackage, type Run } from "@rigora/adapters";
import { cacheDir } from "@rigora/index";
import type { ClaudeTask } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { detectProblems } from "./detect.ts";
import { judge } from "./judge.ts";
import { branchOf, canApply, newer, sameLine } from "./taskPrompt.ts";
import { addTask, readTasks, recordCheck, reportTask } from "./tasks.ts";
import { git, type Pkg } from "./verifyTask.ts";

// Apply fix for packages (plan 0070, step 5): no AI. A branch from the base, the package's range raised in package.json, the
// project's package manager, a lockfile check, rigora_check and a draft pull request. It is a task of Rigora's own, so the
// checked commit can be merged in Rigora (decision 0099).
const LOCKS = ["pnpm-lock.yaml", "yarn.lock", "bun.lock", "package-lock.json"]; // bun.lockb is binary: no button there
const RANGE = /^([~^]?)(\d+\.\d+\.\d+)$/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// Every version of a package a lockfile holds: pnpm and bun keys (name@1.2.3), Yarn 2+ (name@npm:1.2.3), Yarn 1 (version "1.2.3"
// under the name's line), package-lock (node_modules/name with its version).
export function lockVersions(text: string, name: string): Set<string> {
  const n = esc(name);
  const found = new Set<string>();
  const add = (re: RegExp) => {
    for (const m of text.matchAll(re)) found.add(m[1]);
  };
  add(new RegExp(`(?:^|[\\s'"(,])/?${n}@(?:npm:)?(\\d+\\.\\d+\\.\\d+[\\w.+-]*)`, "gm"));
  add(new RegExp(`^"?${n}@[^\\n]*:\\n\\s+version:? "?(\\d[^"\\s]*)"?`, "gm"));
  add(new RegExp(`node_modules/${n}":\\s*\\{\\s*"version":\\s*"([^"]+)"`, "g"));
  return found;
}

// The range of a dependency, with the version raised; only plain ranges (1.2.3, ^1.2.3, ~1.2.3) and only when it stands once.
export function raiseRange(json: string, name: string, fix: string): string | undefined {
  const re = new RegExp(`("${esc(name)}"\\s*:\\s*")([~^]?)(\\d+\\.\\d+\\.\\d+)(")`, "g");
  const all = [...json.matchAll(re)];
  if (all.length !== 1) return undefined;
  const p = JSON.parse(json) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const range = p.dependencies?.[name] ?? p.devDependencies?.[name];
  if (!range || !RANGE.test(range)) return undefined;
  return json.replace(re, `$1$2${fix}$4`);
}

export type Row = { name: string; version: string; fix?: string; keys: string[] };
export type Deps = { gh?: Run; pkg?: Pkg; detect?: typeof detectProblems };

// Starts the work and returns the task at once; done ends when the task has its result (failed with the reason, or checked).
export async function startPackageFix(root: string, row: Row, o: Deps = {}): Promise<{ task: ClaudeTask; done: Promise<void> }> {
  if (!canApply(row)) throw new Error("Apply fix only updates a package within its own major version. Ask your agent for this one.");
  const { name, version, fix } = row;
  const busy = (await readTasks(root)).find((t) => !t.merged && ["queue", "run", "check"].includes(t.state) && t.issues.some((k) => row.keys.includes(k)));
  if (busy) throw new Error(`Task ${busy.id} already works on ${name}.`);
  const task = await addTask(root, `Update ${name} to ${fix}`, `Update ${name} from ${version} to ${fix} or newer within ${version.split(".")[0]}.x.`, row.keys);
  const branch = branchOf(task.id);
  await reportTask(root, task.id, { own: true, start: true, branch, steps: ["Update the package", "Check the lockfile", "Run the checks", "Open a pull request"] });
  const step = (n: number) => reportTask(root, task.id, { step: n });
  const stopped = async () => (await readTasks(root)).find((t) => t.id === task.id)?.state === "stopped";
  const at = join(cacheDir(), "worktrees", `${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${task.id}`);
  const run = async () => {
    const base = (await readGit(root))?.defaultBranch;
    if (!base) throw new Error("there is no base branch to start from");
    await git(root, ["fetch", "-q", "origin", base]).catch(() => {}); // offline: the last fetched base
    const prefix = (await git(root, ["rev-parse", "--show-prefix"])).stdout.trim();
    await git(root, ["worktree", "add", "-q", "-b", branch, at, await baseRef(root, base)]);
    const project = join(at, prefix);
    const json = await readFile(join(project, "package.json"), "utf8");
    const raised = raiseRange(json, name, fix);
    if (!raised) throw new Error(`${name} has no plain version range in package.json on ${base}; ask your agent`);
    await writeFile(join(project, "package.json"), raised);
    let home = project;
    while (!LOCKS.some((f) => existsSync(join(home, f))) && home !== at && dirname(home) !== home) home = dirname(home);
    const lock = LOCKS.find((f) => existsSync(join(home, f)));
    if (!lock) throw new Error(`no lockfile Rigora can read on ${base}`);
    const pm = packageManager(home);
    const field = await readFile(join(home, "package.json"), "utf8").then((t) => String(JSON.parse(t).packageManager), () => "");
    const berry = existsSync(join(home, ".yarnrc.yml")) || Number(/^yarn@(\d+)/.exec(field)?.[1] ?? 1) >= 2;
    // CI=1 makes pnpm and Yarn 2+ keep the lockfile as it is; here it has to change.
    const args: string[] = ({ pnpm: ["install", "--no-frozen-lockfile"], yarn: berry ? ["install", "--no-immutable"] : ["install"] } as Record<string, string[]>)[pm] ?? ["install"];
    const { code, output } = await (o.pkg ?? runPackage)(pm, args, home);
    if (code !== 0) throw new Error(`${pm} install failed: ${output.trim().split("\n").at(-1)?.slice(0, 200) ?? ""}`);
    await step(1);
    const seen = lockVersions(await readFile(join(home, lock), "utf8"), name);
    const now = [...seen].filter((v) => sameLine(version, v) && !newer(fix, v));
    if (seen.has(version)) throw new Error(`the lockfile still has ${name} ${version}: another package holds it there. Ask your agent`);
    if (!now.length) throw new Error(`the lockfile has no ${name} ${fix} or newer after the update`);
    await step(2);
    const to = now.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)!;
    if (await stopped()) return;
    await git(at, ["add", "-A"]);
    await git(at, ["commit", "-q", "-m", `Update ${name} to ${to}`, "-m", `Fixes ${row.keys.length} known ${row.keys.length === 1 ? "vulnerability" : "vulnerabilities"} in ${name} ${version}. Made by Rigora's Apply fix.`]);
    await git(at, ["push", "-q", "-u", "origin", branch]);
    const gh = o.gh ?? ghRun;
    const body = `Updates ${name} from ${version} to ${to} (${row.keys.length} known ${row.keys.length === 1 ? "vulnerability" : "vulnerabilities"}). Made by Rigora's Apply fix; Rigora runs the project's checks on this commit.`;
    const pr = (await gh(["pr", "create", "--draft", "--base", base, "--head", branch, "--title", `Update ${name} to ${to}`, "--body", body], at)).trim().split("\n").at(-1)!;
    const j = await judge(at, { issues: row.keys, gh, pkg: o.pkg, detect: o.detect });
    await step(3);
    const ready = !j.stop && !j.open.length;
    if (ready) await gh(["pr", "ready", pr], at);
    if (!(await stopped())) await recordCheck(root, task.id, { ...j, pr, branch }, true);
  };
  const done = run()
    .catch(async (e: Error & { stderr?: string }) => {
      const why = `${e.stderr?.trim().split("\n").at(-1) || e.message}`.slice(0, 300);
      await reportTask(root, task.id, { failed: why }).catch(() => {});
    })
    .finally(() => git(root, ["worktree", "remove", "--force", at]).catch(() => {}));
  return { task, done };
}
