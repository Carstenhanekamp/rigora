// Taken bij Claude (plan 0029). No Node imports: the app builds the prompt itself, so it can copy it inside the click (WebKit needs that).

export const TASK_ID = /^t[a-z0-9]{6}$/;
export const newTaskId = () => "t" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");

// Text from outside Rigora's own code (issue titles from a crawl, commit subjects, branch names, Payload values)
// goes into a prompt only as short, quoted data on one line, so it cannot add instructions to a task Claude runs.
// Control, line-separator, zero-width, text-direction and Unicode tag characters become a space.
export const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu;
export const oneLine = (v: unknown) => String(v).replace(HIDDEN, " ");
export const promptData = (v: unknown, max = 120) => JSON.stringify(oneLine(v).slice(0, max));

// The text the user copies: the task id and how to report, then the work itself.
export const taskPrompt = (t: { id: string; prompt: string }) =>
  `Rigora-taak ${t.id}.\n${t.prompt}\n\nMeld je voortgang met de MCP-tool rigora_task (task "${t.id}"): eerst start met je stappen, na elke stap step, aan het eind done met de PR of failed met de reden. Zegt rigora_task dat de taak gestopt is, stop dan.`;

// The branch Rigora makes for a task it starts itself; a task on it is checked by Rigora before it counts as ready (plan 0048).
export const branchOf = (id: string) => `rigora/${id}`;

// Model and effort of the runs Rigora starts (Instellingen). Aliases, so Claude Code takes the newest of each.
export const MODELS = ["opus", "sonnet", "haiku", "fable"] as const;
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type RunOptions = { model: (typeof MODELS)[number]; effort: (typeof EFFORTS)[number] };
export const RUN_DEFAULTS: RunOptions = { model: "opus", effort: "high" };
// Only listed values: they end up on a command line.
export const runOptionsOf = (v: { model?: unknown; effort?: unknown } | null | undefined): RunOptions => ({
  model: MODELS.find((m) => m === v?.model) ?? RUN_DEFAULTS.model,
  effort: EFFORTS.find((e) => e === v?.effort) ?? RUN_DEFAULTS.effort,
});
