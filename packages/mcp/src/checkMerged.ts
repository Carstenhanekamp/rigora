import type { ClaudeTask } from "@rigora/protocol";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { detectProblems } from "./detect.ts";
import { worktreeOf } from "./runTask.ts";
import { readTasks, settleTask } from "./tasks.ts";
import { git } from "./verifyTask.ts";

// After a merge (plan 0068): are the task's problems gone on what was merged? On a copy, so the user's folder is not touched.
export async function checkMerged(root: string, id: string, detect = detectProblems): Promise<ClaudeTask | undefined> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (!task?.merged || !task.issues.length) return undefined;
  const at = `${worktreeOf(root, id)}-check`; // the name sweepWorktrees knows, when the app is closed halfway
  const clear = async () => {
    await rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(root, ["worktree", "prune"]).catch(() => {});
  };
  await clear();
  try {
    await git(root, ["worktree", "add", "--detach", at, task.merged]);
    const prefix = (await git(root, ["rev-parse", "--show-prefix"])).stdout.trim();
    // Where the work started; the same for a merge, a squash and a rebase.
    const from = task.commit && (await git(root, ["merge-base", `${task.merged}^1`, task.commit]).then((r) => r.stdout.trim(), () => undefined));
    const problems = await detect(join(at, prefix), task.issues, from || undefined);
    return problems.length ? await settleTask(root, id, "done", { problems, mainAt: Date.now() }) : undefined;
  } finally {
    await clear();
  }
}
