import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { syncPulls } from "./mergedTasks.ts";
import { addTask, readTasks, reportTask, stopTask } from "./tasks.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-merged-"));

it("ends a task when its pull request is merged or closed, and says when the folder misses the merge", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-merged-root-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root }).toString().trim();
  const commit = (name: string) => (writeFileSync(join(root, name), name), git("add", "-A"), git("commit", "-qm", name), git("rev-parse", "HEAD"));
  git("init", "-qb", "main");
  commit("a");
  git("switch", "-qc", "work"); // the user works here
  git("switch", "-q", "main");
  const merge = commit("b");
  git("switch", "-q", "work");

  const add = async (pr: string, own = false) => {
    const t = await addTask(root, "x", "x", ["i"]);
    await reportTask(root, t.id, { start: true, own, ...(own ? { branch: `rigora/${t.id}` } : {}) });
    return (await reportTask(root, t.id, { done: true, pr })).task;
  };
  const merged = await add("https://github.com/x/y/pull/7");
  const closed = await add("#8");
  const open = await add("#9");
  const other = await add("https://github.com/elsewhere/z/pull/7"); // the same number in another repository
  const odd = await add("--web"); // no number: never asked
  const asked: string[] = [];
  const answers: Record<string, unknown> = { 7: { state: "MERGED", baseRefName: "main", mergeCommit: { oid: merge }, url: "https://github.com/x/y/pull/7" }, 8: { state: "CLOSED" }, 9: { state: "OPEN" } };
  const gh = async (args: string[]) => (asked.push(args[2]), JSON.stringify(answers[args[2]]));
  let fetched = 0;
  const fetch = async () => void fetched++;
  const during: unknown[] = [];
  const scan = async () => void during.push((await readTasks(root)).find((t) => t.merged)?.behind);
  const state = async (id: string) => (await readTasks(root)).find((t) => t.id === id)!;

  expect(await syncPulls(root, scan, gh, fetch)).toEqual([merged.id, closed.id]);
  expect(asked).toEqual(["7", "8", "9", "7"]);
  expect(await state(merged.id)).toMatchObject({ state: "done", merged: merge, behind: "main" });
  expect([(await state(closed.id)).state, (await state(open.id)).state, (await state(odd.id)).state, (await state(other.id)).state]).toEqual(["stopped", "pr", "pr", "pr"]);

  expect(during).toEqual([]);

  git("merge", "-q", "main"); // the user pulls
  expect(await syncPulls(root, scan, gh, fetch)).toEqual([]);
  expect((await state(merged.id)).behind).toBeUndefined();
  expect(during).toEqual(["main"]); // scanned once, and still marked while the scan ran
  expect(asked).toEqual(["7", "8", "9", "7", "9", "7"]); // a merged one is not asked again

  const offline = await syncPulls(root, scan, async () => Promise.reject(new Error("offline")), fetch);
  expect([offline, (await state(open.id)).state, fetched]).toEqual([[], "pr", 0]); // the merge was here already

  answers[9] = { state: "MERGED", baseRefName: "main", mergeCommit: { oid: "a".repeat(40) } };
  const broken = async () => (fetched++, Promise.reject(new Error("offline")));
  await syncPulls(root, scan, gh, broken);
  await syncPulls(root, scan, gh, broken);
  expect([(await state(open.id)).behind, fetched]).toEqual(["main", 2]); // a failed fetch is tried again
  await stopTask(root, open.id); // Weghalen
  expect((await state(open.id)).state).toBe("stopped");
});
