import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { ClaudeTask } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { join } from "node:path";
import { isOurs, newTaskId, oneLine, TASK_ID, taskPrompt } from "./taskPrompt.ts";

export { taskPrompt };

// Taken bij Claude (plan 0029, decision 0032): one file per project in the cache folder, written by the app (add, stop) and by `rigora mcp` (report).
// The app and `rigora mcp` both write it while Claude runs a task (plan 0033), so each read-modify-write holds a lock file.
const tasksFile = (root: string) => join(cacheDir(), `tasks-${createHash("sha256").update(root).digest("hex").slice(0, 16)}.json`);
const WEEK = 7 * 24 * 3600_000;
const OPEN = new Set<ClaudeTask["state"]>(["queue", "run", "check"]);

export async function readTasks(root: string): Promise<ClaudeTask[]> {
  // Only a missing file means no tasks: a locked or broken file must not be overwritten by the next write.
  const all = await readFile(tasksFile(root), "utf8").then(
    (t) => JSON.parse(t) as ClaudeTask[],
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw e;
    },
  );
  // A draft waits for the user, so it stays until Weghalen.
  return all.filter((t) => OPEN.has(t.state) || t.state === "draft" || Date.now() - t.updated < WEEK); // finished tasks fade out after a week
}

// What the user still has to see. Gone by itself: a merge that is in the folder with nothing left for the deploy, and a failed
// task whose issues all went along in a pull request that was merged after it failed.
export const shownTasks = (tasks: ClaudeTask[]): ClaudeTask[] =>
  tasks.filter((t) => {
    if (t.state === "stopped") return false;
    if (t.state === "failed") return !t.issues.length || !tasks.some((m) => m.merged && m.updated > t.updated && t.issues.every((i) => m.issues.includes(i)));
    return !t.merged || !!t.behind || !!t.deploy?.length;
  });

const save = (root: string, tasks: ClaudeTask[]) => writeJson(tasksFile(root), tasks);
// A lock older than 10 s was left by a process that died while writing.
async function locked<T>(root: string, work: () => Promise<T>): Promise<T> {
  const lock = `${tasksFile(root)}.lock`;
  await mkdir(dirname(lock), { recursive: true });
  for (let i = 0; ; i++) {
    const handle = await open(lock, "wx").catch((e: NodeJS.ErrnoException) => (e.code === "EEXIST" ? undefined : Promise.reject(e)));
    if (handle) {
      await handle.close();
      break;
    }
    const age = await stat(lock).then((st) => Date.now() - st.mtimeMs, () => 0);
    if (age > 10_000) await rm(lock, { force: true });
    else if (i > 250) throw new Error("De takenlijst is bezet; probeer het opnieuw");
    else await new Promise((r) => setTimeout(r, 20));
  }
  try {
    return await work();
  } finally {
    await rm(lock, { force: true });
  }
}

// Writes in one process go one after another, so a double click never drops a task; the lock covers the other process.
let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(root: string, run: () => Promise<T>): Promise<T> => {
  const work = () => locked(root, run);
  const next = chain.then(work, work);
  chain = next.catch(() => {});
  return next;
};
const FINISHED = new Set<ClaudeTask["state"]>(["check", "draft", "pr", "done", "failed"]); // for the client: nothing it reports changes these

// id: made by the app (it copies the prompt before this call); a new one when left out.
export const addTask = (root: string, title: string, prompt: string, issues: string[] = [], id = newTaskId()): Promise<ClaudeTask> =>
  serial(root, async () => {
    if (typeof title !== "string" || !title.trim() || typeof prompt !== "string" || !prompt.trim()) throw new Error("Een taak heeft een titel en een opdracht");
    if (!TASK_ID.test(id)) throw new Error(`Geen geldige taak-id: ${id}`);
    const tasks = await readTasks(root);
    if (tasks.some((t) => t.id === id)) throw new Error(`Taak ${id} bestaat al`);
    const now = Date.now();
    const task: ClaudeTask = { id, title: oneLine(title).trim().slice(0, 200), prompt: prompt.trim(), issues, state: "queue", created: now, updated: now };
    await save(root, [...tasks, task]);
    return task;
  });

export const stopTask = (root: string, id: string): Promise<void> => serial(root, () => stopOne(root, id));
async function stopOne(root: string, id: string): Promise<void> {
  const tasks = await readTasks(root);
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`Geen taak ${id}`);
  // Weghalen: any other task, so the issues of one that did not get merged can go to Claude again.
  if (task.state !== "stopped") Object.assign(task, { state: "stopped", updated: Date.now() });
  await save(root, tasks);
}

// Mislukt or Gestopt back to the queue, on the user's click; the branch and folder of the last run are reused.
export const retryTask = (root: string, id: string): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error(`Geen taak ${id}`);
    if (task.state !== "failed" && task.state !== "stopped") throw new Error("Alleen een mislukte of gestopte taak kan opnieuw");
    for (const k of ["note", "steps", "done", "pr", "checks", "branch", "own", "deploy"] as const) delete task[k];
    Object.assign(task, { state: "queue", updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// Why a waiting task does not start yet, for example no login of Claude Code. Only while it waits.
export const waitNote = (root: string, id: string, note: string): Promise<void> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== "queue" || task.note === note) return;
    Object.assign(task, { note, updated: Date.now() });
    await save(root, tasks);
  });

// Opnieuw controleren: a draft goes back to Rigora's checks, on the user's click.
export const recheckTask = (root: string, id: string): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    // Also a ready PR: the user may have pushed to it since.
    if (!task || !(task.state === "draft" || (task.state === "pr" && isOurs(task)))) throw new Error("Alleen een pull request van Rigora kan opnieuw gecontroleerd worden");
    for (const k of ["note", "checks"] as const) delete task[k];
    Object.assign(task, { state: "check", updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// What Rigora's own checks found, and which one runs now. Only while it checks, so a stopped task stays stopped.
export const updateCheck = (root: string, id: string, change: Partial<Pick<ClaudeTask, "state" | "note" | "checks" | "pr" | "deploy">>): Promise<ClaudeTask | undefined> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== "check") return task;
    Object.assign(task, change, { updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// What GitHub says about a task's pull request (plan 0050). Under the lock it must still be in the state that was asked about.
export const settleTask = (root: string, id: string, from: ClaudeTask["state"], change: Partial<Pick<ClaudeTask, "state" | "merged" | "behind">>): Promise<ClaudeTask | undefined> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== from) return undefined;
    Object.assign(task, change, change.state ? { updated: Date.now() } : {});
    await save(root, tasks);
    return task;
  });

// own: only Rigora sets it; rigora_task has no such field.
export type TaskReport = { own?: boolean; start?: boolean; steps?: string[]; step?: number; done?: boolean; pr?: string; branch?: string; failed?: string; deploy?: string[] };

// What a client tells about a task. A stopped or finished task does not change: the answer says so.
export const reportTask = (root: string, id: string, report: TaskReport, client?: string): Promise<{ task: ClaudeTask; closed?: "stopped" | "finished" }> =>
  serial(root, () => reportOne(root, id, report, client));
async function reportOne(root: string, id: string, report: TaskReport, client?: string): Promise<{ task: ClaudeTask; closed?: "stopped" | "finished" }> {
  const tasks = await readTasks(root);
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`Geen taak ${id}. Zonder task geeft rigora_task de open taken.`);
  if (task.state === "stopped") return { task, closed: "stopped" };
  if (FINISHED.has(task.state)) return { task, closed: "finished" };
  if (report.start || report.steps) {
    Object.assign(task, { state: "run", done: 0, ...(report.steps ? { steps: report.steps.map(oneLine) } : {}) });
    delete task.note; // a wait note no longer applies
  }
  if (typeof report.step === "number") Object.assign(task, { state: "run", done: Math.max(0, Math.min(report.step, task.steps?.length ?? report.step)) });
  if (report.branch && !task.own) task.branch = oneLine(report.branch);
  if (report.own) task.own = true;
  if (report.deploy) task.deploy = report.deploy.map(oneLine).slice(0, 8);
  // In a run Rigora started, done means Rigora checks it first (plan 0048).
  if (report.done) Object.assign(task, { state: task.own ? "check" : report.pr ? "pr" : "done", done: task.steps?.length ?? task.done, ...(report.pr ? { pr: oneLine(report.pr) } : {}) });
  if (report.failed) Object.assign(task, { state: "failed", note: oneLine(report.failed) });
  Object.assign(task, { updated: Date.now(), ...(client ? { client } : {}) });
  await save(root, tasks);
  return { task };
}

const STATE: Record<ClaudeTask["state"], string> = { queue: "waiting", run: "running", check: "Rigora runs the checks", draft: "draft, the user is next", pr: "ready for review", done: "done", failed: "failed", stopped: "stopped by the user" };

export function formatTask(t: ClaudeTask): string {
  const steps = t.steps?.length ? ` · step ${Math.min((t.done ?? 0) + 1, t.steps.length)} of ${t.steps.length}` : "";
  return `${t.id} · ${t.merged ? `merged${t.behind ? `, not in the user's folder yet (${t.behind})` : ""}` : STATE[t.state]}${t.state === "run" ? steps : ""} · ${t.title}${t.pr ? ` · ${t.pr}` : ""}${t.note ? ` · ${t.note}` : ""}`;
}

// Short answer: the open tasks first (running, then waiting, oldest first), then up to 5 finished ones.
export function formatTasks(tasks: ClaudeTask[]): string {
  const open = tasks.filter((t) => OPEN.has(t.state)).sort((a, b) => (a.state === "run" ? 0 : 1) - (b.state === "run" ? 0 : 1) || a.created - b.created);
  const closed = tasks.filter((t) => !OPEN.has(t.state) && t.state !== "stopped").sort((a, b) => b.updated - a.updated).slice(0, 5);
  if (!open.length && !closed.length) return "No tasks. The user sends one with Naar Claude in Rigora.";
  const next = open.find((t) => t.state === "queue");
  return [
    `${open.length} open task${open.length === 1 ? "" : "s"}${next ? `; next: ${next.id} (call rigora_task with task "${next.id}" for its prompt)` : ""}.`,
    ...open.map(formatTask),
    ...(closed.length ? ["Finished:", ...closed.map(formatTask)] : []),
  ].join("\n");
}
