// Taken bij Claude (plan 0029). No Node imports: the app builds the prompt itself, so it can copy it inside the click (WebKit needs that).

export const TASK_ID = /^t[a-z0-9]{6}$/;
export const newTaskId = () => "t" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");

// Text from outside Rigora's own code (issue titles from a crawl, commit subjects, branch names, Payload values)
// goes into a prompt only as short, quoted data on one line, so it cannot add instructions to a task Claude runs.
export const promptData = (v: unknown, max = 120) =>
  JSON.stringify(String(v).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, max));

// The text the user copies: the task id and how to report, then the work itself.
export const taskPrompt = (t: { id: string; prompt: string }) =>
  `Rigora-taak ${t.id}.\n${t.prompt}\n\nMeld je voortgang met de MCP-tool rigora_task (task "${t.id}"): eerst start met je stappen, na elke stap step, aan het eind done met de PR of failed met de reden. Zegt rigora_task dat de taak gestopt is, stop dan.`;
