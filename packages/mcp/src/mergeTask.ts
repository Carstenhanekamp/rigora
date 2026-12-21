import { ciOf, ghRun, type Run } from "@rigora/adapters";
import type { Ci, PullState } from "@rigora/protocol";
import { branchOf, isOurs } from "./taskPrompt.ts";
import { readTasks, settleTask } from "./tasks.ts";

// The merge of a task's pull request (plan 0068, decision 0099). Only the app calls this, from the click in the merge window: no
// MCP tool does, and `gh pr merge` stays refused for Claude.
async function pullOf(root: string, id: string, gh: Run) {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (!task?.pr || !isOurs(task)) throw new Error("This task has no pull request of Rigora");
  const branch = branchOf(id); // never what a client reported
  const p = JSON.parse(await gh(["pr", "view", branch, "--json", "number,url,state,isDraft,headRefOid,baseRefName,mergeable,statusCheckRollup"], root).catch(fail));
  const pull: PullState = { number: Number(p.number), url: String(p.url), base: String(p.baseRefName), state: p.state, same: !!task.commit && p.headRefOid === task.commit, draft: !!p.isDraft, conflict: p.mergeable === "CONFLICTING", ...(p.state === "OPEN" && p.mergeable === "UNKNOWN" ? { unsure: true } : {}), ...((ci?: Ci) => (ci ? { ci } : {}))(ciOf(p.statusCheckRollup)) };
  return { task, branch, pull };
}
const fail = (e: Error & { stderr?: string }): never => {
  throw new Error(`GitHub: ${String(e.stderr || e.message).trim().split("\n").pop()?.slice(0, 300) || "no answer"}`);
};

// For the merge window: what GitHub says now.
export const readPull = async (root: string, id: string, gh: Run = ghRun): Promise<PullState> => (await pullOf(root, id, gh)).pull;

// "queued": the repository has a merge queue, so GitHub merges later.
export async function mergeTask(root: string, id: string, gh: Run = ghRun): Promise<"merged" | "queued"> {
  const { task, branch, pull } = await pullOf(root, id, gh);
  if (pull.state === "MERGED") return "merged"; // merged on GitHub meanwhile
  if (pull.state !== "OPEN") throw new Error("The pull request is closed.");
  if (task.state !== "pr" || !task.commit) throw new Error("Rigora has not checked this work yet. Choose Check again first.");
  if (!pull.same) {
    await settleTask(root, id, "pr", { fresh: task.fresh ?? 1 });
    throw new Error("The pull request has commits that Rigora did not check. Nothing was merged. Choose Check again first.");
  }
  if (pull.draft) throw new Error("The pull request is still a draft. Choose Check again first.");
  if (pull.conflict) throw new Error(`The work conflicts with ${pull.base}. Nothing was merged. Choose Continue in Claude Code and solve it there.`);
  if (pull.ci === "failed") throw new Error("A check on GitHub failed. Nothing was merged.");
  if (pull.ci === "running") throw new Error("GitHub is still running its checks. Nothing was merged. Try again when they are done.");
  const repo = JSON.parse(await gh(["repo", "view", "--json", "viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed"], root).catch(fail));
  const allowed = { MERGE: repo.mergeCommitAllowed, SQUASH: repo.squashMergeAllowed, REBASE: repo.rebaseMergeAllowed } as Record<string, boolean>;
  const method = [String(repo.viewerDefaultMergeMethod), "MERGE", "SQUASH", "REBASE"].find((m) => allowed[m]) ?? "MERGE";
  // GitHub itself refuses when the branch moved after the look above.
  await gh(["pr", "merge", branch, `--${method.toLowerCase()}`, "--match-head-commit", task.commit], root).catch(fail);
  const after = await gh(["pr", "view", branch, "--json", "state", "--jq", ".state"], root).catch(() => "MERGED");
  return after.trim() === "OPEN" ? "queued" : "merged";
}
