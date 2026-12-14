// Taken bij Claude (plan 0029). No Node imports: the app builds the prompt itself, so it can copy it inside the click (WebKit needs that).

export const TASK_ID = /^t[a-z0-9]{6}$/;
export const newTaskId = () => "t" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");

// The text the user copies: the task id and how to report, then the work itself.
export const taskPrompt = (t: { id: string; prompt: string }) =>
  `Rigora-taak ${t.id}.\n${t.prompt}\n\nMeld je voortgang met de MCP-tool rigora_task (task "${t.id}"): eerst start met je stappen, na elke stap step, aan het eind done met de PR of failed met de reden. Zegt rigora_task dat de taak gestopt is, stop dan.`;
