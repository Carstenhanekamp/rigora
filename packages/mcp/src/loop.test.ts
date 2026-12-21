import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding, SecurityOverview } from "@rigora/protocol";
import { expect, it } from "vitest";
import { checkMerged } from "./checkMerged.ts";
import { detectProblems } from "./detect.ts";
import { mergeTask, readPull } from "./mergeTask.ts";
import { syncPulls } from "./mergedTasks.ts";
import { parsePlan, planArgs } from "./planTask.ts";
import { formatUnchecked, projectChecks } from "./projectChecks.ts";
import { DENIED, onTaskEnd, setRunOptions, startTask, sweepWorktrees, worktreeOf, type Spawn } from "./runTask.ts";
import { addTask, answerPlan, askChange, readTasks, reportTask, retryTask, setPlan, settleTask, shownTasks, stopTask, tasksFile, updateCheck } from "./tasks.ts";

// The loop from scan to live (plan 0068).
process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-loop-"));
setRunOptions({ review: false });

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-loop-root-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root }).toString().trim();
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "package.json"), '{"scripts":{"test":"vitest"}}');
  git("add", ".");
  git("commit", "-q", "-m", "start");
  return { root, git };
};
const get = async (root: string, id: string) => (await readTasks(root)).find((t) => t.id === id)!;
const COMMIT = "c".repeat(40);
// A task of Rigora whose pull request is checked and waits for the user.
async function ready(root: string, issues: string[] = []) {
  const t = await addTask(root, "Fix", "Fix it.", issues);
  await reportTask(root, t.id, { start: true, own: true, branch: `rigora/${t.id}` });
  await reportTask(root, t.id, { done: true, pr: "https://github.com/x/y/pull/7" });
  await updateCheck(root, t.id, { state: "pr", commit: COMMIT, checks: [{ name: "test", ok: true }] });
  return t.id;
}
const github = (view: object, seen: string[][] = []) => {
  let merged = false;
  const gh = async (args: string[]) => {
    seen.push(args);
    if (args[0] === "repo") return JSON.stringify({ viewerDefaultMergeMethod: "SQUASH", mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false });
    if (args[1] === "merge") return (merged = true), "";
    if (args.includes("--jq")) return merged ? "MERGED\n" : "OPEN\n";
    return JSON.stringify({ number: 7, url: "https://github.com/x/y/pull/7", state: "OPEN", isDraft: false, headRefOid: COMMIT, baseRefName: "main", mergeable: "MERGEABLE", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }], ...view });
  };
  return { gh, seen, merges: () => seen.filter((a) => a[1] === "merge") };
};

it("merges only the commit it checked, with green checks, without a conflict", async () => {
  const { root } = repo();
  const id = await ready(root);
  const running = [{ status: "IN_PROGRESS", conclusion: null }];
  const bad: [object, RegExp][] = [
    [{ headRefOid: "d".repeat(40) }, /did not check/],
    [{ isDraft: true }, /draft/],
    [{ mergeable: "CONFLICTING" }, /conflicts with main/],
    [{ statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }] }, /check on GitHub failed/],
    [{ statusCheckRollup: running }, /still running/],
    [{ state: "CLOSED" }, /closed/],
  ];
  for (const [view, why] of bad) {
    const { gh, merges } = github(view);
    await expect(mergeTask(root, id, gh)).rejects.toThrow(why);
    expect(merges()).toEqual([]);
  }
  expect((await get(root, id)).fresh).toBe(1); // the new commit is known now
  expect(await readPull(root, id, github({ statusCheckRollup: running }).gh)).toMatchObject({ number: 7, same: true, ci: "running" });

  const good = github({});
  expect(await mergeTask(root, id, good.gh)).toBe("merged");
  expect(good.merges()).toEqual([["pr", "merge", `rigora/${id}`, "--squash", "--match-head-commit", COMMIT]]);
});

it("does not merge work that is not checked, or that is not Rigora's", async () => {
  const { root } = repo();
  const id = await ready(root);
  await askChange(root, id, "A customer may cancel");
  const { gh, merges } = github({});
  await expect(mergeTask(root, id, gh)).rejects.toThrow(/not checked this work/);
  const other = await addTask(root, "x", "x");
  await reportTask(root, other.id, { start: true, branch: "feature/x" });
  await reportTask(root, other.id, { done: true, pr: "#9" });
  await expect(mergeTask(root, other.id, gh)).rejects.toThrow(/no pull request of Rigora/);
  expect(merges()).toEqual([]);
});

it("asks for a change in the same work, and a stop leaves the pull request waiting", async () => {
  const { root } = repo();
  const id = await ready(root);
  await askChange(root, id, "  A customer may cancel  ");
  let t = await get(root, id);
  expect(t).toMatchObject({ state: "queue", ask: "A customer may cancel", pr: "https://github.com/x/y/pull/7" });
  expect([t.commit, t.checks]).toEqual([undefined, undefined]); // the old proof does not count for new work
  expect(t.prompt).toContain("Later the user asked for this change: A customer may cancel");
  await stopTask(root, id);
  t = await get(root, id);
  expect([t.state, t.ask]).toEqual(["draft", undefined]);
  await expect(askChange(root, id, " ")).rejects.toThrow(/one sentence/);
  expect(shownTasks([t])).toHaveLength(1);
});

it("keeps a pull request that waits, however old, and the reason of a failed run", async () => {
  const { root } = repo();
  const id = await ready(root);
  const failed = await addTask(root, "y", "y");
  await reportTask(root, failed.id, { start: true });
  await reportTask(root, failed.id, { failed: "tests do not start" });
  await retryTask(root, failed.id);
  expect(await get(root, failed.id)).toMatchObject({ state: "queue", before: "tests do not start" });
  const done = await addTask(root, "z", "z");
  await reportTask(root, done.id, { start: true });
  await reportTask(root, done.id, { done: true });
  const old = JSON.parse(readFileSync(tasksFile(root), "utf8")).map((t: { updated: number }) => ({ ...t, updated: Date.now() - 30 * 86_400_000 }));
  writeFileSync(tasksFile(root), JSON.stringify(old));
  const left = (await readTasks(root)).map((t) => t.id);
  expect(left).toContain(id);
  expect(left).not.toContain(done.id);
});

it("plans first: Claude only reads, and builds what the user approved", async () => {
  const { root, git } = repo();
  const task = await addTask(root, "Orders", "Protect the orders.", [], undefined, true);
  const plan = { change: ["Only staff can change orders"], same: ["Customers can still order"], files: ["collections/Orders.ts"], you: [], choices: [{ question: "Who may delete?", options: ["Nobody, it is safest", "Admins"] }] };
  let args: string[] = [];
  const spawn: Spawn = (_bin, a) => ((args = a), { done: Promise.resolve({ code: 0, output: "", result: plan }), kill: () => {} });
  await startTask(root, task.id, { bin: "claude", spawn, signedIn: async () => true, pkg: async () => ({ code: 0, output: "" }), gh: async () => "" });
  for (let i = 0; i < 4000 && (await get(root, task.id)).state !== "plan"; i++) await new Promise((r) => setTimeout(r, 25));
  expect(await get(root, task.id)).toMatchObject({ state: "plan", plan });
  expect(git("log", "--oneline", "--all").split("\n")).toHaveLength(1); // nothing was changed
  expect(args.join(" ")).not.toContain("acceptEdits");
  expect(args[args.indexOf("--tools") + 1]).toBe("Read,Grep,Glob"); // a command could write in the task's own folder
  expect(planArgs({ model: "opus", effort: "high", review: true } as never, DENIED).join(" ")).not.toMatch(/acceptEdits|Bash\(git push -u/);

  await answerPlan(root, task.id, { build: [1] });
  const t = await get(root, task.id);
  expect(t.state).toBe("queue");
  expect(t.planFirst).toBeUndefined();
  expect(t.prompt).toMatch(/approved this plan[\s\S]*Only staff can change orders[\s\S]*Who may delete\? Admins/);
  await expect(answerPlan(root, task.id, { build: [] })).rejects.toThrow(/no plan/);
  expect([parsePlan({ change: [] }), parsePlan("text"), parsePlan(null)]).toEqual([undefined, undefined, undefined]);
});

it("looks for the problem again the way it was found", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-detect-"));
  mkdirSync(join(root, "app"));
  writeFileSync(join(root, "package.json"), '{"dependencies":{"next":"15","payload":"3"}}');
  const finding = (key: string) => ({ key, source: "osv", rule: "r", severity: "high", title: "x" }) as Finding;
  const keys = ["scanner:osv:a", "scanner:osv:b", "domain:dns:error:shop.example", "scanner:gitleaks:k:f:c:1", "blog:post:1"];
  const found = await detectProblems(root, keys, undefined, async () => [finding("osv:b")], () => "/bin/osv");
  expect(found).toEqual([
    { key: "scanner:osv:a", state: "gone" },
    { key: "scanner:osv:b", state: "open" },
    { key: "domain:dns:error:shop.example", state: "later" }, // a branch cannot show this
    { key: "scanner:gitleaks:k:f:c:1", state: "later" },
  ]);
  // A scanner that fails or is missing never reads as solved.
  for (const [scan, has] of [[async () => Promise.reject(new Error("no")), () => "/bin/osv"], [async () => [], () => undefined]] as const) expect((await detectProblems(root, ["scanner:osv:a"], undefined, scan as never, has as never))[0].state).toBe("later");
});

it("marks new commits after the check, and checks what was merged on a copy", async () => {
  const { root, git } = repo();
  const id = await ready(root, ["scanner:osv:a"]);
  const answer = (o: object) => async (args: string[]) => (args[1] === "view" ? JSON.stringify({ state: "OPEN", baseRefName: "main", url: "https://github.com/x/y/pull/7", headRefOid: "d".repeat(40), commits: [{ oid: COMMIT }, { oid: "e".repeat(40) }, { oid: "d".repeat(40) }], ...o }) : "");
  await syncPulls(root, undefined, answer({}), async () => {});
  expect(await get(root, id)).toMatchObject({ state: "pr", fresh: 2 });

  const head = git("rev-parse", "HEAD");
  await settleTask(root, id, "pr", { state: "done", merged: head });
  const seen: string[] = [];
  const t = await checkMerged(root, id, async (at, keys) => (seen.push(readFileSync(join(at, "package.json"), "utf8")), keys.map((key) => ({ key, state: "gone" as const }))));
  expect(t).toMatchObject({ problems: [{ key: "scanner:osv:a", state: "gone" }], mainAt: expect.any(Number) });
  expect(seen).toHaveLength(1);
  expect(git("worktree", "list").split("\n")).toHaveLength(1); // the copy is gone
});

it("counts Semgrep hits against the commit the work started from, never against the user's folder", async () => {
  const { root, git } = repo();
  const from = git("rev-parse", "HEAD");
  const write = (hits: number) => writeFileSync(join(root, "a.ts"), "x".repeat(hits));
  // One hit per character in a.ts.
  const scan = async () => [...readFileSync(join(root, "a.ts"), "utf8")].map((_, n) => ({ key: `semgrep:r:a.ts:${n + 1}` }) as Finding);
  const at = async (start: number, now: number, keys: number[]) => {
    git("checkout", "-q", "--detach", from);
    write(start), git("add", "."), git("commit", "-qm", "before", "--allow-empty");
    const before = git("rev-parse", "HEAD");
    write(now), git("add", "."), git("commit", "-qm", "after", "--allow-empty");
    return (await detectProblems(root, keys.map((n) => `scanner:semgrep:r:a.ts:${n}`), before, scan as never, () => "/bin/semgrep")).map((p) => p.state);
  };
  expect(await at(1, 0, [1])).toEqual(["gone"]);
  expect(await at(1, 1, [1])).toEqual(["open"]);
  expect(await at(2, 1, [1])).toEqual(["gone"]);
  expect(await at(2, 1, [1, 2])).toEqual(["gone", "open"]);
  expect(await at(1, 1, [2])).toEqual(["later"]); // the second one was only in the user's own folder
});

const run = (over: Partial<Parameters<typeof startTask>[2] & object> = {}) => ({ bin: "claude", signedIn: async () => true, pkg: async () => ({ code: 0, output: "" }), detect: async () => [], gh: async () => "", ...over });
const until = async (root: string, id: string, state: string) => {
  for (let i = 0; i < 4000 && (await get(root, id)).state !== state; i++) await new Promise((r) => setTimeout(r, 25));
  return get(root, id);
};

it("keeps a client from starting a task that waits for a plan, also after Change the plan", async () => {
  const { root } = repo();
  const t = await addTask(root, "x", "x", [], undefined, true);
  await reportTask(root, t.id, { start: true, own: true }, "claude-code");
  await expect(reportTask(root, t.id, { done: true }, "cursor")).rejects.toThrow(/plan first/); // during the plan run
  await setPlan(root, t.id, { change: ["a"], same: [], files: [], you: [], choices: [] });
  await answerPlan(root, t.id, { change: "Differently" });
  await expect(reportTask(root, t.id, { start: true }, "cursor")).rejects.toThrow(/plan first/);
  expect((await get(root, t.id)).state).toBe("queue");
  expect((await reportTask(root, t.id, { failed: "no plan" })).task.state).toBe("failed"); // Rigora itself
});

it("keeps a change that came too late for the merge, on the screen and on the branch", async () => {
  const { root, git } = repo();
  const id = await ready(root);
  const old = git("rev-parse", "HEAD");
  await askChange(root, id, "A customer may cancel");
  let state = "OPEN";
  const gh = async (args: string[]) => (args.includes(".state") ? state : args.includes(".headRefOid") ? old : args.includes(".url") ? "https://github.com/x/y/pull/7" : args.includes("--jq") || args[1] === "ready" ? "" : JSON.stringify({ state: "MERGED", mergeCommit: { oid: old }, baseRefName: "main", url: "https://github.com/x/y/pull/7", headRefOid: old }));
  const spawn: Spawn = (_bin, _args, dir) => {
    writeFileSync(join(dir, "more.txt"), "more");
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "more"], { cwd: dir });
    state = "MERGED"; // someone merges on GitHub during the run
    return { done: Promise.resolve({ code: 0, output: "" }), kill: () => {} };
  };
  await startTask(root, id, run({ spawn, gh }));
  expect(await until(root, id, "draft")).toMatchObject({ state: "draft", note: expect.stringMatching(/merged without the newest work/) });
  await syncPulls(root, undefined, gh, async () => {});
  expect(await get(root, id)).toMatchObject({ state: "draft", note: expect.stringMatching(/still on the task's branch/) });

  // Merged before the run started: Claude does not start on a branch that is over.
  const late = await ready(root);
  await askChange(root, late, "Something else");
  await startTask(root, late, run({ gh, spawn: () => expect.unreachable() }));
  expect((await until(root, late, "failed")).note).toMatch(/merged before this change started/);
});

it("takes the address of the pull request from GitHub, and starts a change right after a run", async () => {
  const { root } = repo();
  const t = await addTask(root, "x", "x");
  let runs = 0;
  const spawn: Spawn = (_bin, _args, dir) => {
    writeFileSync(join(dir, `${++runs}.txt`), "x");
    writeFileSync(join(dir, ".gitignore"), "node_modules");
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    for (let i = 0; i < (process.platform === "win32" ? 1000 : 12_000); i++) writeFileSync(join(dir, "node_modules", `${i}`), ""); // removing it takes a moment, as in a real project
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "x"], { cwd: dir });
    return { done: reportTask(root, t.id, { done: true, ...(runs > 1 ? { pr: "https://other.example/pull/12" } : {}) }).then(() => ({ code: 0, output: "" })), kill: () => {} };
  };
  const gh = async (args: string[]) => (args.includes(".url") ? "https://github.com/x/y/pull/12\n" : "");
  let asked = false;
  onTaskEnd((_root, task) => {
    if (task.id !== t.id || asked) return;
    asked = true; // before the folder of the run is removed
    void askChange(root, t.id, "Also this").then(() => startTask(root, t.id, run({ spawn, gh })));
  });
  await startTask(root, t.id, run({ spawn, gh }));
  for (let i = 0; i < 4000 && runs < 2; i++) await new Promise((r) => setTimeout(r, 25));
  expect(runs).toBe(2);
  expect((await until(root, t.id, "draft")).pr).toBe("https://github.com/x/y/pull/12");
  onTaskEnd(() => {});
});

it("removes the folder of a merged task, and keeps it while it is checked", async () => {
  const { root } = repo();
  const id = await ready(root);
  const dir = worktreeOf(root, id);
  execFileSync("git", ["worktree", "add", "-q", "--detach", dir], { cwd: root });
  await settleTask(root, id, "pr", { state: "done", merged: COMMIT });
  await sweepWorktrees(root);
  expect(existsSync(dir)).toBe(true);
  writeFileSync(tasksFile(root), JSON.stringify((await readTasks(root)).map((t) => ({ ...t, updated: Date.now() - 2 * 3600_000 }))));
  await sweepWorktrees(root);
  expect(existsSync(dir)).toBe(false);
  expect(await get(root, id)).toBeDefined();
});

it("never calls a check done that failed or did not run", () => {
  const security = { runs: [{ source: "osv", ranAt: 5, findings: [], resolved: [] }, { source: "semgrep", ranAt: 5, error: "no rules", findings: [], resolved: [] }], installed: { osv: true, semgrep: true, gitleaks: false }, ignored: [] } as unknown as SecurityOverview;
  const rows = projectChecks({ project: { framework: "nextjs" }, indexedAt: 9, security, domains: { names: [], checks: [] }, reports: [], issues: [] });
  const state = Object.fromEntries(rows.map((r) => [r.id, r.missing ? "missing" : r.state]));
  expect(state).toEqual({ code: "ran", osv: "ran", ci: "never", gitleaks: "missing", semgrep: "failed", pages: "never", domains: "never", review: "never" });
  expect(formatUnchecked(rows)).toContain("Unsafe code patterns (failed: no rules)");
  expect(formatUnchecked(rows.filter((r) => r.state === "ran"))).toBeUndefined();
  expect(projectChecks({ project: { framework: "unknown" } as never, indexedAt: 9, security, domains: { names: [], checks: [] }, reports: [], issues: [] })[0].state).toBe("part");
});
