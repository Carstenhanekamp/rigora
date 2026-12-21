import { CHECK_SCRIPTS, failReason, installOf, packageManager, runPackage, runScript, scriptsOf, type ScriptResult } from "@rigora/adapters";
import type { TaskCheck, TaskProblem } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

// The proof behind Klaar voor review (plan 0048, decision 0072): Rigora runs the project's own checks on the task's commit.

// No end-to-end tests: they need browsers and a running site.
const SCRIPTS = [...CHECK_SCRIPTS, "test", "test:unit", "build"];
const LOCKS = ["pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "package-lock.json"];

export type Pkg = typeof runPackage;
export type Review = (dir: string, commit: string, checks: TaskCheck[]) => Promise<{ open: string[]; deploy: string[]; ok: boolean }>;
// detect: the task's own problems, looked for again in the project folder of the checked commit.
export type Detect = (project: string) => Promise<TaskProblem[]>;
export type Proof = { checks: TaskCheck[]; open: string[]; deploy: string[]; commit: string; problems: TaskProblem[] }; // open: why the PR stays a draft, in the user's words

export const git = (cwd: string, args: string[]) => promisify(execFile)("git", args, { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
// Commits on the task's branch that the merged pull request did not have, such as a change asked for just before the merge. Only when
// Git is sure: a commit it does not know gives another code.
export const leftOut = (cwd: string, tip: string, merged: string) =>
  /^[0-9a-f]{40,64}$/.test(merged) ? git(cwd, ["merge-base", "--is-ancestor", tip, merged]).then(() => false, (e) => e.code === 1) : Promise.resolve(false);
export const LEFT_OUT = "The pull request was merged without the newest work. That work is still on the task's branch.";
const out = (cwd: string, args: string[]) => git(cwd, args).then((r) => r.stdout.trim(), () => undefined);

// What is not committed, without what a build writes by itself. undefined: Git could not say.
export const leftOf = (dir: string) =>
  git(dir, ["status", "--porcelain"]).then(
    (r) => r.stdout.split("\n").filter(Boolean).map((l) => l.slice(3)).filter((f) => !/(^|\/)next-env\.d\.ts$|\.tsbuildinfo$/.test(f)),
    () => undefined,
  );
export const isClean = async (dir: string) => (await leftOf(dir))?.length === 0;

// The checks run on the commit in a clean folder of their own, so they never touch the task's folder and prove exactly that commit.
// prefix: where the project is inside its repository.
export async function verifyTask(dir: string, on: { base: string; branch: string; pr: boolean; prefix: string; at?: string }, say: (line: string, now?: string) => Promise<void>, pkg: Pkg = runPackage, signal?: AbortSignal, review?: Review, detect?: Detect): Promise<Proof> {
  const open: string[] = [];
  const deploy: string[] = [];
  if (on.pr && (await isClean(dir))) {
    // Work pushed from another computer comes in; only forward, so nothing here is lost.
    await git(dir, ["fetch", "origin", on.branch]).then(() => git(dir, ["merge", "--ff-only", "FETCH_HEAD"])).catch(() => {});
  }
  const left = await leftOf(dir);
  if (left?.length !== 0) open.push(`not committed: ${left?.slice(0, 3).join(", ") ?? "unknown"}${left && left.length > 3 ? ` and ${left.length - 3} more` : ""}`);
  const commit = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  // Asked of GitHub itself: a clone of one branch has no local copy of this one.
  const onGitHub = async () => {
    const there = await out(dir, ["ls-remote", "origin", `refs/heads/${on.branch}`]);
    if (there === undefined) return "GitHub cannot be reached, so it is not certain everything is there";
    if (there.split(/\s/)[0] !== commit) return "the branch on GitHub differs from the task's folder";
  };
  const apart = on.pr ? await onGitHub() : undefined;
  if (apart) open.push(apart);

  const at = on.at ?? `${dir}-check`; // next to the task's folder, or where the caller says
  const clear = async () => {
    await rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(dir, ["worktree", "prune"]).catch(() => {});
  };
  await clear(); // left by an app that was closed
  try {
    await git(dir, ["worktree", "add", "--detach", at, commit]);
    const checks = await runAll(open);
    let problems: TaskProblem[] = [];
    if (detect && !signal?.aborted) {
      await git(at, ["checkout", "--force", "--detach", commit]); // a build or the comparison may have changed files
      await say("Rigora: looking for the problem again", "looking for the problem again");
      problems = await detect(join(at, on.prefix)).catch(() => []);
      const still = problems.filter((p) => p.state === "open").length;
      if (still) open.push(problems.length === 1 ? "the problem is still found" : `${still} of ${problems.length} problems are still found`);
    }
    if (review && !signal?.aborted && !open.length) {
      await git(at, ["checkout", "--force", "--detach", commit]); // the comparison may have left the old one
      await say("Rigora: second review", "second review");
      const r = await review(at, commit, checks);
      checks.push({ name: "second review", ok: r.ok });
      open.push(...r.open);
      deploy.push(...r.deploy);
    }
    if (!signal?.aborted && !open.length) {
      // Worked on while the checks ran: the proof is for another commit.
      const moved = (await out(dir, ["rev-parse", "HEAD"])) !== commit || (on.pr && (await onGitHub()));
      if (moved) open.push("work was added during the checks; check again");
    }
    return { checks, open, deploy, commit, problems };
  } finally {
    await clear();
  }

  async function runAll(open: string[]): Promise<TaskCheck[]> {
    if (signal?.aborted) return [];
    const project = join(at, on.prefix);
    const names = await scriptsOf(project);
    const scripts = SCRIPTS.filter((s) => names.includes(s));
    if (!scripts.length) return open.push("no lint, typecheck, tests or build to run"), [];
    await say("Rigora: installing", "installing");
    const broken = await install(project);
    if (broken) return open.push(`installing did not work: ${broken}`), [];
    const results: ScriptResult[] = [];
    for (const s of scripts) {
      if (signal?.aborted) return [];
      await say(`Rigora: ${s}`, s);
      const r = await script(project, s);
      await say(`Rigora: ${s} ${r.ok ? "passed" : `failed\n${r.tail}`}`);
      results.push(r);
    }
    const before = await failedBefore(project, results.filter((r) => !r.ok).map((r) => r.script));
    if (before.size) await say(`Rigora: ${[...before].join(", ")} already failed before this task`);
    const checks = results.map((r): TaskCheck => ({ name: r.script, ok: r.ok, ...(before.has(r.script) && { before: true }), ...(r.place && { place: r.place }) }));
    for (const c of checks) if (!c.ok && !c.before) open.push(`${c.name} fails${c.place ? ` (${c.place})` : ""}`);
    if (!checks.some((c) => c.ok) && !open.length) open.push("no check passes, not even before this task");
    return checks;
  }

  // The folder with the lockfile: the project's own, or the workspace around it.
  function lockHome(project: string): string {
    for (let d = project; ; d = dirname(d)) {
      if (LOCKS.some((f) => existsSync(join(d, f)))) return d;
      if (basename(d) === basename(at) || dirname(d) === d) return project;
    }
  }
  function script(project: string, name: string) {
    const pm = packageManager(lockHome(project));
    return runScript(project, name, (_pm, s, cwd) => pkg(pm, ["run", s], cwd, signal));
  }
  async function install(project: string): Promise<string | undefined> {
    const home = lockHome(project);
    const pm = packageManager(home);
    const field = await readFile(join(home, "package.json"), "utf8").then((t) => String(JSON.parse(t).packageManager), () => "");
    const berry = existsSync(join(home, ".yarnrc.yml")) || Number(/^yarn@(\d+)/.exec(field)?.[1] ?? 1) >= 2;
    const { code, output } = await pkg(pm, installOf(pm, berry, existsSync(join(home, "package-lock.json"))).split(" ").slice(1), home, signal);
    if (code === 0) return undefined;
    await say(`Rigora: installing failed\n${output.trim().split("\n").slice(-20).join("\n")}`);
    return failReason(output) || `code ${code}`;
  }

  // The same scripts on the commit the task started from. Cannot tell: it counts as open.
  async function failedBefore(project: string, scripts: string[]): Promise<Set<string>> {
    const failed = new Set<string>();
    if (!scripts.length || signal?.aborted) return failed;
    try {
      await say("Rigora: checking whether this already failed", "checking whether this already failed");
      const from = (await git(at, ["merge-base", on.base, commit])).stdout.trim();
      await git(at, ["checkout", "--force", "--detach", from]);
      await git(at, ["clean", "-ffdx", "--quiet"]); // build output of the new commit would make the old one fail
      const names = await scriptsOf(project);
      if (await install(project)) return failed;
      for (const s of scripts) if (names.includes(s) && !signal?.aborted && !(await script(project, s)).ok) failed.add(s);
    } catch {}
    return signal?.aborted ? new Set() : failed;
  }
}
