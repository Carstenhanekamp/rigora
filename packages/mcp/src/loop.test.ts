import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding, SecurityOverview } from "@rigora/protocol";
import { expect, it } from "vitest";
import { checkMerged, checkMerges } from "./checkMerged.ts";
import { detectProblems } from "./detect.ts";
import { mergeTask, readPull } from "./mergeTask.ts";
import { syncPulls } from "./mergedTasks.ts";
import { formatUnchecked, projectChecks } from "./projectChecks.ts";
import { addTask, formatTasks, readTasks, reportTask, settleTask, shownTasks, stopTask, tasksFile } from "./tasks.ts";

// The loop from scan to live (plan 0068).
process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-loop-"));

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
// What Rigora's check left on a task, written as the check would.
const patch = async (root: string, id: string, change: object) => writeFileSync(tasksFile(root), JSON.stringify((await readTasks(root)).map((t) => (t.id === id ? { ...t, ...change } : t))));
// A task of Rigora whose pull request is checked and waits for the user.
async function ready(root: string, issues: string[] = []) {
  const t = await addTask(root, "Fix", "Fix it.", issues);
  await reportTask(root, t.id, { start: true, own: true, branch: `rigora/${t.id}` });
  await reportTask(root, t.id, { done: true, pr: "https://github.com/x/y/pull/7" });
  await patch(root, t.id, { state: "pr", commit: COMMIT, checks: [{ name: "test", ok: true }] });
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
  expect(await readPull(root, id, github({ mergeable: "UNKNOWN" }).gh)).toMatchObject({ conflict: false, unsure: true }); // not a green tick yet
  expect((await readPull(root, id, github({}).gh)).unsure).toBeUndefined();

  const good = github({});
  expect(await mergeTask(root, id, good.gh)).toBe("merged");
  expect(good.merges()).toEqual([["pr", "merge", `rigora/${id}`, "--squash", "--match-head-commit", COMMIT]]);
});

it("does not merge work that is not checked, or that is not Rigora's", async () => {
  const { root } = repo();
  const id = await ready(root);
  await patch(root, id, { commit: undefined });
  const { gh, merges } = github({});
  await expect(mergeTask(root, id, gh)).rejects.toThrow(/not checked this work/);
  const other = await addTask(root, "x", "x");
  await reportTask(root, other.id, { start: true, branch: "feature/x" });
  await reportTask(root, other.id, { done: true, pr: "#9" });
  await expect(mergeTask(root, other.id, gh)).rejects.toThrow(/no pull request of Rigora/);
  expect(merges()).toEqual([]);
});

it("keeps a pull request that waits, however old, and the reason of a failed run", async () => {
  const { root } = repo();
  const id = await ready(root);
  const failed = await addTask(root, "y", "y");
  await reportTask(root, failed.id, { start: true });
  await reportTask(root, failed.id, { failed: "tests do not start" });
  expect(await get(root, failed.id)).toMatchObject({ state: "failed", note: "tests do not start" });
  const done = await addTask(root, "z", "z");
  await reportTask(root, done.id, { start: true });
  await reportTask(root, done.id, { done: true });
  const old = JSON.parse(readFileSync(tasksFile(root), "utf8")).map((t: { updated: number }) => ({ ...t, updated: Date.now() - 30 * 86_400_000 }));
  writeFileSync(tasksFile(root), JSON.stringify(old));
  const left = (await readTasks(root)).map((t) => t.id);
  expect(left).toContain(id);
  expect(left).not.toContain(done.id);
});

it("looks for the problem again the way it was found", async () => {
  const { root } = repo();
  const finding = (key: string) => ({ key, source: "osv", rule: "r", severity: "high", title: "x" }) as Finding;
  const keys = ["scanner:osv:a", "scanner:osv:b", "domain:dns:error:shop.example", "scanner:gitleaks:k:f:c:1", "blog:post:1"];
  // At the start both were there; now only b.
  const twice = (start: Finding[], now: Finding[]) => { let n = 0; return async () => (n++ ? start : now); };
  const found = await detectProblems(root, keys, "HEAD", twice([finding("osv:a"), finding("osv:b")], [finding("osv:b")]), () => "/bin/osv");
  expect(found).toEqual([
    { key: "scanner:osv:a", state: "gone" },
    { key: "scanner:osv:b", state: "open" },
    { key: "domain:dns:error:shop.example", state: "later" }, // a branch cannot show this
    { key: "scanner:gitleaks:k:f:c:1", state: "later" },
  ]);
  // A scanner that fails or is missing never reads as solved.
  for (const [scan, has] of [[async () => Promise.reject(new Error("no")), () => "/bin/osv"], [async () => [], () => undefined]] as const) expect((await detectProblems(root, ["scanner:osv:a"], "HEAD", scan as never, has as never))[0].state).toBe("later");
  // Never in the commit the work started from, only in files the user did not push: not solved.
  expect((await detectProblems(root, ["scanner:osv:a", "scanner:semgrep:r:a.ts:1"], "HEAD", async () => [], () => "/bin/x")).map((p) => p.state)).toEqual(["later", "later"]);
  expect((await detectProblems(root, ["scanner:osv:a"], "0".repeat(40), async () => [], () => "/bin/x"))[0].state).toBe("later"); // the start is not known
});

it("reads the project itself again too: gone only when it was in the pushed code", async () => {
  const { root, git } = repo();
  const file = join(root, ".rigora", "memory", "0001-cache.md");
  mkdirSync(join(root, ".rigora", "memory"), { recursive: true });
  writeFileSync(file, "# 0001 Cache\n\n## Choice\n\n[TO FILL IN]\n");
  const at = async (from: string) => (await detectProblems(root, ["memory:unfilled:.rigora/memory/0001-cache.md"], from))[0].state;
  git("add", "."), git("commit", "-qm", "open");
  const open = git("rev-parse", "HEAD");
  expect(await at(open)).toBe("open");
  writeFileSync(file, "# 0001 Cache\n\n## Choice\n\nIt is faster.\n");
  git("add", "."), git("commit", "-qm", "fixed");
  const fixed = git("rev-parse", "HEAD");
  expect(await at(open)).toBe("gone");
  git("checkout", "-q", "--detach", fixed); // the look at the start left the old one
  expect(await at(fixed)).toBe("later");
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

it("checks a merge later when the app closed before it had a result, and tries a failing one once", async () => {
  const { root, git } = repo();
  const merged = git("rev-parse", "HEAD");
  const [cut, fails, seen] = [await ready(root, ["scanner:osv:a"]), await ready(root, ["scanner:osv:b"]), await ready(root, ["scanner:osv:c"])];
  for (const id of [cut, fails, seen]) await settleTask(root, id, "pr", { state: "done", merged, mergedAt: 1, ...(id === seen ? { mainAt: 2 } : {}) });
  await ready(root, ["scanner:osv:d"]); // not merged
  const tried: string[] = [];
  const check = async (_root: string, id: string) => {
    tried.push(id);
    if (id === fails) throw new Error("no");
  };
  await Promise.all([checkMerges(root, check), checkMerges(root, check)]);
  await checkMerges(root, check);
  expect(tried.sort()).toEqual([cut, fails].sort());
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
  expect(await at(0, 0, [1])).toEqual(["later"]);
  expect(await at(1, 1, [2])).toEqual(["later"]); // the second one was only in the user's own folder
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
