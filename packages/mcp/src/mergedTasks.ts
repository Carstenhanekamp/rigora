import { fetchRemote, ghRun, type Run } from "@rigora/adapters";
import { branchOf, isOurs } from "./taskPrompt.ts";
import { readTasks, settleTask } from "./tasks.ts";
import { git } from "./verifyTask.ts";

// Plan 0050: the user merges or closes a pull request on GitHub, so Rigora has to ask. Gives the ids that ended.
// Never touches the user's folder: only `git fetch`, so the next task starts from the new main.
// scan: runs once a merge is in the folder; until it is done the task stays `behind`, so solved issues are not offered again.
export async function syncPulls(root: string, scan: () => Promise<unknown> = async () => {}, gh: Run = ghRun, fetch = fetchRemote): Promise<string[]> {
  const ended: string[] = [];
  for (const t of await readTasks(root)) {
    // done with a PR: Opnieuw controleren already saw the merge.
    if (t.merged || !t.pr || !(t.state === "pr" || t.state === "draft" || t.state === "done")) continue;
    // What a client reported never becomes an argument of gh: our own branch, or only the number.
    const which = isOurs(t) ? branchOf(t.id) : t.pr.match(/^(?:https:\/\/\S+\/pull\/|#?)(\d+)(?:\/.*)?$/)?.[1];
    if (!which) continue;
    const pr = await gh(["pr", "view", which, "--json", "state,baseRefName,mergeCommit,url"], root).then((out) => JSON.parse(out), () => undefined); // offline, signed out: next time
    if (/^https:/.test(t.pr) && !t.pr.toLowerCase().startsWith(String(pr?.url).toLowerCase())) continue; // the same number in another repository
    if (pr?.state === "CLOSED" && (await settleTask(root, t.id, t.state, { state: "stopped" }))) ended.push(t.id);
    const commit = String(pr?.mergeCommit?.oid ?? "");
    if (pr?.state !== "MERGED" || !/^[0-9a-f]{40,64}$/.test(commit)) continue;
    if (await settleTask(root, t.id, t.state, { state: "done", merged: commit, behind: String(pr.baseRefName) })) ended.push(t.id);
  }
  const arrived: string[] = [];
  for (const t of await readTasks(root)) {
    if (!t.behind || !t.merged) continue;
    // Here and not at the merge, so a fetch that failed is tried again.
    if (!(await git(root, ["cat-file", "-e", `${t.merged}^{commit}`]).then(() => true, () => false))) await fetch(root).catch(() => {});
    if (await hasCommit(root, t.merged)) arrived.push(t.id);
  }
  if (arrived.length) await scan().catch(() => {}); // no scanner: the old findings stay
  for (const id of arrived) await settleTask(root, id, "done", { behind: undefined });
  return ended;
}

// A commit Git does not know is not in the folder either.
const hasCommit = (root: string, commit: string) => git(root, ["merge-base", "--is-ancestor", commit, "HEAD"]).then(() => true, () => false);
