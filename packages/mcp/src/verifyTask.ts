import { CHECK_SCRIPTS, installOf, packageManager, runPackage, runScript, scriptsOf, type ScriptResult } from "@rigora/adapters";
import type { TaskCheck } from "@rigora/protocol";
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
export type Proof = { checks: TaskCheck[]; open: string[]; deploy: string[] }; // open: why the PR stays a draft, in the user's words

export const git = (cwd: string, args: string[]) => promisify(execFile)("git", args, { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const out = (cwd: string, args: string[]) => git(cwd, args).then((r) => r.stdout.trim(), () => undefined);

// What is not committed, without what a build writes by itself. undefined: Git could not say.
export const leftOf = (dir: string) =>
  git(dir, ["status", "--porcelain"]).then(
    (r) => r.stdout.split("\n").filter(Boolean).map((l) => l.slice(3)).filter((f) => !/(^|\/)next-env\.d\.ts$|\.tsbuildinfo$/.test(f)),
    () => undefined,
  );
export const isClean = async (dir: string) => (await leftOf(dir))?.length === 0;
const lastLine = (s: string) => s.trim().split("\n").pop()?.trim().slice(0, 160) ?? "";

// The checks run on the commit in a clean folder of their own, so they never touch the task's folder and prove exactly that commit.
// prefix: where the project is inside its repository.
export async function verifyTask(dir: string, on: { base: string; branch: string; pr: boolean; prefix: string }, say: (line: string, now?: string) => Promise<void>, pkg: Pkg = runPackage, signal?: AbortSignal, review?: Review): Promise<Proof> {
  const open: string[] = [];
  const deploy: string[] = [];
  if (on.pr && (await isClean(dir))) {
    // Work pushed from another computer comes in; only forward, so nothing here is lost.
    await git(dir, ["fetch", "origin", on.branch]).then(() => git(dir, ["merge", "--ff-only", "FETCH_HEAD"])).catch(() => {});
  }
  const left = await leftOf(dir);
  if (left?.length !== 0) open.push(`niet gecommit: ${left?.slice(0, 3).join(", ") ?? "onbekend"}${left && left.length > 3 ? ` en nog ${left.length - 3}` : ""}`);
  const commit = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  // Asked of GitHub itself: a clone of one branch has no local copy of this one.
  const onGitHub = async () => {
    const there = await out(dir, ["ls-remote", "origin", `refs/heads/${on.branch}`]);
    if (there === undefined) return "GitHub is niet bereikbaar, dus niet zeker of alles er staat";
    if (there.split(/\s/)[0] !== commit) return "de branch op GitHub is anders dan de map van de taak";
  };
  const apart = on.pr ? await onGitHub() : undefined;
  if (apart) open.push(apart);

  const at = `${dir}-check`;
  const clear = async () => {
    await rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(dir, ["worktree", "prune"]).catch(() => {});
  };
  await clear(); // left by an app that was closed
  try {
    await git(dir, ["worktree", "add", "--detach", at, commit]);
    const checks = await runAll(open);
    if (review && !signal?.aborted && !open.length) {
      await git(at, ["checkout", "--force", "--detach", commit]); // the comparison may have left the old one
      await say("Rigora: tweede review", "tweede review");
      const r = await review(at, commit, checks);
      checks.push({ name: "tweede review", ok: r.ok });
      open.push(...r.open);
      deploy.push(...r.deploy);
    }
    if (!signal?.aborted && !open.length) {
      // Worked on while the checks ran: the proof is for another commit.
      const moved = (await out(dir, ["rev-parse", "HEAD"])) !== commit || (on.pr && (await onGitHub()));
      if (moved) open.push("er kwam werk bij tijdens de checks; controleer opnieuw");
    }
    return { checks, open, deploy };
  } finally {
    await clear();
  }

  async function runAll(open: string[]): Promise<TaskCheck[]> {
    if (signal?.aborted) return [];
    const project = join(at, on.prefix);
    const names = await scriptsOf(project);
    const scripts = SCRIPTS.filter((s) => names.includes(s));
    if (!scripts.length) return open.push("geen lint, typecheck, tests of build om te draaien"), [];
    await say("Rigora: installeren", "installeren");
    const broken = await install(project);
    if (broken) return open.push(`installeren lukte niet: ${broken}`), [];
    const results: ScriptResult[] = [];
    for (const s of scripts) {
      if (signal?.aborted) return [];
      await say(`Rigora: ${s}`, s);
      const r = await script(project, s);
      await say(`Rigora: ${s} ${r.ok ? "geslaagd" : `mislukt\n${r.tail}`}`);
      results.push(r);
    }
    const before = await failedBefore(project, results.filter((r) => !r.ok).map((r) => r.script));
    if (before.size) await say(`Rigora: ${[...before].join(", ")} faalde al vóór deze taak`);
    const checks = results.map((r): TaskCheck => ({ name: r.script, ok: r.ok, ...(before.has(r.script) && { before: true }), ...(r.place && { place: r.place }) }));
    for (const c of checks) if (!c.ok && !c.before) open.push(`${c.name} faalt${c.place ? ` (${c.place})` : ""}`);
    if (!checks.some((c) => c.ok) && !open.length) open.push("geen enkele check slaagt, ook niet vóór deze taak");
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
    return code === 0 ? undefined : lastLine(output) || `code ${code}`;
  }

  // The same scripts on the commit the task started from. Cannot tell: it counts as open.
  async function failedBefore(project: string, scripts: string[]): Promise<Set<string>> {
    const failed = new Set<string>();
    if (!scripts.length || signal?.aborted) return failed;
    try {
      await say("Rigora: kijken of dit al faalde", "kijken of dit al faalde");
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
