// Taken bij Claude (plan 0029). No Node imports: the app builds the prompt itself, so it can copy it inside the click (WebKit needs that).
import type { CheckId, ClaudeTask, Issue } from "@rigora/protocol";

export const TASK_ID = /^t[a-z0-9]{6}$/;
export const newTaskId = () => "t" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");

// Text from outside Rigora's own code (issue titles from a crawl, commit subjects, branch names, Payload values)
// goes into a prompt only as short, quoted data on one line, so it cannot add instructions to a task Claude runs.
// Control, line-separator, zero-width, text-direction and Unicode tag characters become a space.
export const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu;
export const oneLine = (v: unknown) => String(v).replace(HIDDEN, " ");
export const promptData = (v: unknown, max = 120) => JSON.stringify(oneLine(v).slice(0, max));

export const TOO_LATE = "The pull request was merged before your change started. Send the change as a new task.";
// Why there is no pull request; the Fix page picks the next step from these.
export const NO_ACCESS = "GitHub cannot find this repository, or the GitHub account on this computer may not open it";
export const NO_ANSWER = "GitHub did not answer, so it is not certain whether there is a pull request";
// Lines that tasks of earlier versions may hold under the problems: what the user approved or changed later.
export const APPROVED = "The user approved this plan. Build exactly this:";
export const CHANGE = "Later the user asked for this change:";
// The titles an issue task names: lines that start with quoted data of promptData. Only real JSON strings, so reading them never fails.
export const titlesIn = (prompt: string): string[] =>
  [...prompt.split(`\n${APPROVED}`)[0].split(`\n${CHANGE}`)[0].matchAll(/^- ("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")/gm)].map((m) => JSON.parse(m[1]) as string);

// The text the user copies: the task id and how to report, then the work itself.
export const taskPrompt = (t: { id: string; prompt: string }) =>
  `Rigora task ${t.id}.\n${t.prompt}\n\nReport your progress with the MCP tool rigora_task (task "${t.id}"): first "start" with your steps, "step" after each step, and at the end "done" with the PR or failed with the reason. If rigora_task says the task was stopped, stop.`;

// The branch Rigora makes for a task it starts itself; a task on it is checked by Rigora before it counts as ready (plan 0048).
export const branchOf = (id: string) => `rigora/${id}`;
// Its work is on Rigora's own branch, so Rigora can open and check it. A task the user gave to another tool can be anywhere.
export const isOurs = (t: Pick<ClaudeTask, "id" | "own" | "branch">) => !!t.own || t.branch === branchOf(t.id);

// Known leaks in packages (OSV-Scanner) are a task of their own: only there may Claude change package versions.
export const isPackageIssue = (key: string) => key.startsWith("scanner:osv:");
// A package row on Issues stands for all its leaks; tasks and ignores use their keys (plan 0050).
export const keysOf = (i: Pick<Issue, "key" | "leaks">) => i.leaks?.map((l) => l.key) ?? [i.key];
// Apply fix (plan 0070, step 5): only an update within the same line, which a package manager does without an AI. On 0.x the minor
// version is the line. Everything else (a new major version, no fixed version) is a task for the agent.
const VERSION = /^\d+\.\d+\.\d+$/;
export const newer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true }) > 0;
export const sameLine = (a: string, b: string) => {
  const [x, y] = [a.split("."), b.split(".")];
  return x[0] === y[0] && (x[0] !== "0" || x[1] === y[1]);
};
export const canApply = (p?: { name: string; version: string; fix?: string }): p is { name: string; version: string; fix: string } =>
  !!p?.fix && /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(p.name) && VERSION.test(p.version) && VERSION.test(p.fix) && sameLine(p.version, p.fix) && newer(p.fix, p.version);
export const isPackageTask = (t: { issues: string[] }) => t.issues.length > 0 && t.issues.every(isPackageIssue);

// A new commit on a branch is a new failed build with a key of its own, but the same problem: without the commit.
export const stemOf = (key: string) => key.replace(/^(git:ci-failed:.+):[0-9a-f]{7}$/, "$1");
// A task can also be about a blog post or a hosting step; those are no issue Rigora can look for again.
export const isIssueKey = (key: string) => /^(index|payload|memory|scanner|git:ci-failed|domain|findability):/.test(key);

// New feature on Workflows: a task like the others, that builds instead of solves (decision 0105).
export const isFeature = (t: Pick<ClaudeTask, "issues">) => t.issues.some((k) => k.startsWith("feature:"));

// The checks of a project by name (plan 0068).
export const CHECK_LABEL: Record<CheckId, string> = {
  code: "Code and database rules",
  osv: "Known leaks in packages",
  ci: "Build and tests on GitHub",
  gitleaks: "Leaked keys and passwords",
  semgrep: "Unsafe code patterns",
  pages: "Pages and search engines",
  domains: "Domain and mail",
  review: "Second look by Claude",
};

// The check that finds an issue with this key.
export const checkOf = (key: string): CheckId =>
  key.startsWith("scanner:") ? ((["semgrep", "gitleaks", "osv"] as const).find((s) => key.startsWith(`scanner:${s}:`)) ?? "review") : key.startsWith("git:") ? "ci" : key.startsWith("domain:") ? "domains" : key.startsWith("findability:") ? "pages" : "code";
