import { CHECK_SCRIPTS, installOf, packageManager, runPackage, runScript, scriptsOf, type ScriptResult } from "@rigora/adapters";
import type { TaskCheck } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

// The proof behind Klaar voor review (plan 0048, decision 0072): Rigora runs the project's own checks on the task's branch.

// No end-to-end tests: they need browsers and a running site.
const SCRIPTS = [...CHECK_SCRIPTS, "test", "test:unit", "build"];

export type Pkg = typeof runPackage;
export type Proof = { checks: TaskCheck[]; open: string[] }; // open: why the PR stays a draft, in the user's words

export const git = (cwd: string, args: string[]) => promisify(execFile)("git", args, { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
export const isClean = (dir: string) => git(dir, ["status", "--porcelain"]).then((r) => !r.stdout.trim(), () => false);
const lastLine = (s: string) => s.trim().split("\n").pop()?.trim().slice(0, 160) ?? "";

export async function verifyTask(dir: string, on: { base: string; branch: string; pr: boolean }, say: (line: string, now?: string) => Promise<void>, pkg: Pkg = runPackage, signal?: AbortSignal): Promise<Proof> {
  const open: string[] = [];
  if (!(await isClean(dir))) open.push("niet alles is gecommit");
  if (on.pr) {
    await git(dir, ["fetch", "origin", on.branch]).catch(() => {}); // offline: compare with what is known
    const [here, there] = await Promise.all(["HEAD", `refs/remotes/origin/${on.branch}`].map((r) => git(dir, ["rev-parse", r]).then((x) => x.stdout.trim(), () => "")));
    if (here !== there) open.push("de branch op GitHub is anders dan de map van de taak");
  }

  const run = (pm: string, script: string, cwd: string) => pkg(pm, ["run", script], cwd, signal);
  const install = async (cwd: string) => {
    const pm = packageManager(cwd);
    const { code, output } = await pkg(pm, installOf(pm, existsSync(join(cwd, ".yarnrc.yml")), existsSync(join(cwd, "package-lock.json"))).split(" ").slice(1), cwd, signal);
    return code === 0 ? undefined : lastLine(output) || `code ${code}`;
  };

  const names = await scriptsOf(dir);
  const scripts = SCRIPTS.filter((s) => names.includes(s));
  if (!scripts.length) return { checks: [], open: [...open, "geen lint, typecheck, tests of build om te draaien"] };
  await say("Rigora: installeren", "installeren");
  const broken = await install(dir);
  if (broken) return { checks: [], open: [...open, `installeren lukte niet: ${broken}`] };

  const results: ScriptResult[] = [];
  for (const s of scripts) {
    if (signal?.aborted) break;
    await say(`Rigora: ${s}`, s);
    const r = await runScript(dir, s, run, signal);
    await say(`Rigora: ${s} ${r.ok ? "geslaagd" : `mislukt\n${r.tail}`}`);
    results.push(r);
  }
  const before = await failedBefore(dir, on.base, results.filter((r) => !r.ok).map((r) => r.script));
  if (before.size) await say(`Rigora: ${[...before].join(", ")} faalde al vóór deze taak`);
  const checks = results.map((r): TaskCheck => ({ name: r.script, ok: r.ok, ...(before.has(r.script) && { before: true }), ...(r.place && { place: r.place }) }));
  for (const c of checks) if (!c.ok && !c.before) open.push(`${c.name} faalt${c.place ? ` (${c.place})` : ""}`);
  if (!checks.some((c) => c.ok) && !open.length) open.push("geen enkele check slaagt, ook niet vóór deze taak");
  return { checks, open };

  // The same scripts on the commit the task started from, in a folder of their own so the task's branch is never moved.
  async function failedBefore(dir: string, base: string, scripts: string[]): Promise<Set<string>> {
    const failed = new Set<string>();
    if (!scripts.length || signal?.aborted) return failed;
    const old = `${dir}-base`;
    try {
      const from = (await git(dir, ["merge-base", base, "HEAD"])).stdout.trim();
      await rm(old, { recursive: true, force: true, maxRetries: 3 });
      await git(dir, ["worktree", "add", "--force", "--detach", old, from]);
      const names = await scriptsOf(old);
      await say("Rigora: kijken of dit al faalde", "kijken of dit al faalde");
      if (await install(old)) return failed; // cannot tell, so it counts as open
      for (const s of scripts) if (names.includes(s) && !signal?.aborted && !(await runScript(old, s, run, signal)).ok) failed.add(s);
    } catch {
      /* cannot tell, so it counts as open */
    } finally {
      await rm(old, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      await git(dir, ["worktree", "prune"]).catch(() => {});
    }
    return failed;
  }
}
