import type { ClaudeTask } from "@rigora/protocol";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { detectProblems } from "./detect.ts";
import { cacheDir } from "@rigora/index";
import { createHash } from "node:crypto";
import { readTasks, settleTask } from "./tasks.ts";
import { git } from "./verifyTask.ts";

// After a merge (plan 0068): are the task's problems gone on what was merged? On a copy, so the user's folder is not touched.
export async function checkMerged(root: string, id: string, detect = detectProblems): Promise<ClaudeTask | undefined> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (!task?.merged || !task.issues.length) return undefined;
  const at = join(cacheDir(), "worktrees", `${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${id}-check`);
  const clear = async () => {
    await rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(root, ["worktree", "prune"]).catch(() => {});
  };
  await clear();
  try {
    await git(root, ["worktree", "add", "--detach", at, task.merged]);
    const prefix = (await git(root, ["rev-parse", "--show-prefix"])).stdout.trim();
    // Where the work started; the same for a merge, a squash and a rebase. Not known: the commit before the merge.
    const before = `${task.merged}^1`;
    const from = task.commit && (await git(root, ["merge-base", before, task.commit]).then((r) => r.stdout.trim(), () => ""));
    const problems = await detect(join(at, prefix), task.issues, from || before);
    return problems.length ? await settleTask(root, id, "done", { problems, mainAt: Date.now() }) : undefined;
  } finally {
    await clear();
  }
}

// Every merge without a result, also one that was cut off when the app closed. Once per start of the app, so one that keeps failing
// does not scan every minute; one at a time.
const tried = new Set<string>();
const busy = new Set<string>();
export async function checkMerges(root: string, check: (root: string, id: string) => Promise<unknown> = checkMerged): Promise<void> {
  if (busy.has(root)) return;
  busy.add(root);
  try {
    for (const t of await readTasks(root)) {
      const key = join(root, t.id);
      if (!t.mergedAt || t.mainAt || !t.issues.length || tried.has(key)) continue;
      tried.add(key);
      await check(root, t.id).catch(() => {});
    }
  } finally {
    busy.delete(root);
  }
}
