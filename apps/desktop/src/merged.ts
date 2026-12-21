import type { CheckRow, ClaudeTask, Issue, TaskProblem } from "@rigora/protocol";
import { checkOf, isIssueKey, keysOf, stemOf } from "@rigora/mcp/task-prompt";

// What became of a merged task's problems (plan 0068). "gone" and "open" only when Rigora looked after the merge; anything else is
// "later", so the tab never says solved on a guess.
export function outcomeOf(task: ClaudeTask, issues: Issue[], checks: CheckRow[]): { gone: number; open: string[]; later: number } {
  const known = new Map(issues.flatMap((i) => keysOf(i).map((k) => [stemOf(k), i] as const)));
  const since = task.mergedAt ?? task.updated;
  const result = { gone: 0, open: [] as string[], later: 0 };
  for (const { key, state } of task.problems?.length ? task.problems : task.issues.filter(isIssueKey).map((key): TaskProblem => ({ key, state: "later" }))) {
    const issue = known.get(stemOf(key));
    if (issue?.ignored) continue; // the user settled it, such as a leaked key that was replaced
    const check = checks.find((c) => c.id === checkOf(key));
    // The user's folder does not have the merge yet, so what is found there says nothing about it.
    const local = ["code", "osv", "semgrep"].includes(checkOf(key));
    // A Semgrep key ends with the nth hit, which shifts when another one is solved: only the count of what was merged says something.
    const looked = !key.startsWith("scanner:semgrep:") && !(local && task.behind) && check?.state !== "failed" && (issue?.at && !local ? issue.at : (check?.at ?? 0)) > since;
    if (looked) issue ? result.open.push(key) : result.gone++;
    else if (task.mainAt && state !== "later") state === "gone" ? result.gone++ : result.open.push(key);
    else result.later++;
  }
  return result;
}

export const outcomeText = (o: ReturnType<typeof outcomeOf>) => {
  const all = o.gone + o.open.length + o.later;
  return !all ? "" : !o.gone && !o.open.length ? "Not checked again" : o.gone === all ? "No longer detected" : o.open.length === all ? "Still detected" : `${o.gone} of ${all} no longer detected`;
};
