import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { ClaudeTask, TaskCheck, TaskPlan, TaskProblem } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { join } from "node:path";
import { APPROVED, CHANGE, isOurs, newTaskId, oneLine, TASK_ID, taskPrompt } from "./taskPrompt.ts";

export { taskPrompt };

// Taken bij Claude (plan 0029, decision 0032): one file per project in the cache folder, written by the app (add, stop) and by `rigora mcp` (report).
// The app and `rigora mcp` both write it while Claude runs a task (plan 0033), so each read-modify-write holds a lock file.
export const tasksFile = (root: string) => join(cacheDir(), `tasks-${createHash("sha256").update(root).digest("hex").slice(0, 16)}.json`);
const WEEK = 7 * 24 * 3600_000;
const QUARTER = 90 * 24 * 3600_000; // merged fixes, for the tab Merged (decision 0101)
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
  // A plan, a draft and a ready pull request wait for the user, so they stay until Weghalen, a merge or a close.
  const waits = (t: ClaudeTask) => OPEN.has(t.state) || t.state === "plan" || t.state === "draft" || t.state === "pr";
  return all.filter((t) => waits(t) || Date.now() - t.updated < (t.merged ? QUARTER : WEEK)); // finished tasks fade out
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
    else if (i > 250) throw new Error("The task list is busy; try again");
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
// What Rigora found out about a commit; gone once the work goes on.
const PROOF = ["checks", "commit", "fresh", "problems"] as const;
const FINISHED = new Set<ClaudeTask["state"]>(["plan", "check", "draft", "pr", "done", "failed"]); // for the client: nothing it reports changes these

// id: made by the app (it copies the prompt before this call); a new one when left out.
export const addTask = (root: string, title: string, prompt: string, issues: string[] = [], id = newTaskId(), planFirst = false): Promise<ClaudeTask> =>
  serial(root, async () => {
    if (typeof title !== "string" || !title.trim() || typeof prompt !== "string" || !prompt.trim()) throw new Error("A task has a title and a prompt");
    if (!TASK_ID.test(id)) throw new Error(`Not a valid task id: ${id}`);
    const tasks = await readTasks(root);
    if (tasks.some((t) => t.id === id)) throw new Error(`Task ${id} already exists`);
    const now = Date.now();
    const task: ClaudeTask = { id, title: oneLine(title).trim().slice(0, 200), prompt: prompt.trim(), issues, state: "queue", ...(planFirst ? { planFirst } : {}), created: now, updated: now };
    await save(root, [...tasks, task]);
    return task;
  });

export const stopTask = (root: string, id: string): Promise<void> => serial(root, () => stopOne(root, id));
async function stopOne(root: string, id: string): Promise<void> {
  const tasks = await readTasks(root);
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`No task ${id}`);
  // Weghalen: any other task, so the issues of one that did not get merged can go to Claude again.
  // Work on a pull request, also Rigora's check of it: only that stops, the pull request still waits for the user.
  const keep = !!task.pr && OPEN.has(task.state);
  if (task.state !== "stopped") Object.assign(task, keep ? { state: "draft", note: "you stopped this before the check was done; check the work again" } : { state: "stopped" }, { updated: Date.now() });
  if (keep) delete task.ask;
  await save(root, tasks);
}

// Mislukt or Gestopt back to the queue, on the user's click; the branch and folder of the last run are reused.
export const retryTask = (root: string, id: string): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error(`No task ${id}`);
    if (task.state !== "failed" && task.state !== "stopped") throw new Error("Only a failed or stopped task can run again");
    const before = task.state === "failed" ? task.note : undefined; // the next run, and the user, still know why
    // A run that continued on a pull request goes on in it.
    for (const k of ["note", "steps", "done", ...(task.ask ? [] : (["pr", "branch"] as const)), ...PROOF, "own", "deploy"] as const) delete task[k];
    Object.assign(task, { state: "queue", updated: Date.now(), ...(before ? { before } : {}) });
    await save(root, tasks);
    return task;
  });

const clip = (s: unknown) => {
  const text = typeof s === "string" ? s.trim().slice(0, 2000) : "";
  if (!text) throw new Error("Write in one sentence what should change");
  return text;
};

// Ask for a change (plan 0068): Claude goes on with finished work in the same branch and pull request. The request is part of the
// task from here on, so the second review and a new try know it too.
export const askChange = (root: string, id: string, text: unknown): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (!task || !isOurs(task) || !["pr", "draft", "done"].includes(task.state) || task.merged) throw new Error("Only finished work of Rigora that is not merged yet can be changed");
    const ask = clip(text);
    // own: until Rigora starts it, another client may take it, and then no check of Rigora follows.
    for (const k of ["note", "steps", "done", "before", "own", ...PROOF] as const) delete task[k];
    Object.assign(task, { state: "queue", ask, prompt: `${task.prompt}\n\n${CHANGE} ${ask}`, updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// The plan Claude wrote; only while the read-only run is on, so a stopped task stays stopped.
export const setPlan = (root: string, id: string, plan: TaskPlan): Promise<ClaudeTask | undefined> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== "run") return task;
    delete task.ask;
    Object.assign(task, { state: "plan", plan, updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// Build this (answers: the picked option per question) or Change the plan (change: what the user wants different).
export const answerPlan = (root: string, id: string, answer: { build?: unknown; change?: unknown }): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== "plan" || !task.plan) throw new Error("This task has no plan that waits for you");
    if (answer.change !== undefined) Object.assign(task, { ask: clip(answer.change) });
    else {
      const picked = Array.isArray(answer.build) ? answer.build.map(Number) : [];
      const choices = task.plan.choices.map((c, i) => `- ${c.question} ${c.options[picked[i]] ?? c.options[0]}`);
      delete task.planFirst;
      const list = (title: string, lines: string[]) => (lines.length ? [`${title}:`, ...lines.map((l) => `- ${l}`)] : []);
      task.prompt = [task.prompt, "", APPROVED, ...list("What changes", task.plan.change), ...list("What stays the same", task.plan.same), ...list("Files", task.plan.files), ...(choices.length ? ["The user chose:", ...choices] : [])].join("\n");
    }
    delete task.own; // as in askChange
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

// Opnieuw controleren: a draft goes back to Rigora's checks, on the user's click. Also work without a pull request, which this opens.
export const recheckTask = (root: string, id: string): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    // Also a ready PR: the user may have pushed to it since.
    if (!task || !((task.state === "draft" && isOurs(task)) || ((task.state === "pr" || (task.state === "done" && !!task.commit && !task.merged)) && isOurs(task)))) throw new Error("Only a pull request from Rigora can be checked again");
    for (const k of ["note", ...PROOF] as const) delete task[k];
    Object.assign(task, { state: "check", updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// What Rigora's own checks found, and which one runs now. Only while it checks, so a stopped task stays stopped.
export const updateCheck = (root: string, id: string, change: Partial<Pick<ClaudeTask, "state" | "note" | "checks" | "pr" | "deploy" | "commit" | "problems">>): Promise<ClaudeTask | undefined> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== "check") return task;
    Object.assign(task, change, { updated: Date.now() });
    await save(root, tasks);
    return task;
  });

// What rigora_check found (plan 0070): the proof of the agent's last commit. Ready only without anything open.
export const recordCheck = (root: string, id: string, j: { stop?: string; open: string[]; checks: TaskCheck[]; problems: TaskProblem[]; commit?: string; pr?: string; branch?: string }): Promise<ClaudeTask> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error(`No task ${id}. Without task, rigora_task lists the open tasks.`);
    if (task.merged || task.state === "stopped") throw new Error(`${id} is ${task.merged ? "merged" : "stopped"}; nothing changed`);
    // Rigora's own runs have their own check and second review; a waiting task or a plan is not worked on yet.
    if (isOurs(task) || ["queue", "plan", "check"].includes(task.state)) throw new Error(`${id} is checked by Rigora itself; nothing changed`);
    const open = j.stop ? [j.stop] : j.open;
    for (const k of PROOF) delete task[k];
    // While the agent works the task stays running, so its next reports still count; done picks draft while this is open.
    Object.assign(task, { state: task.state === "run" ? "run" : open.length ? "draft" : j.pr ? "pr" : "done", note: open.length ? open.join(" · ") : undefined, checks: j.checks, updated: Date.now() });
    if (j.commit && !open.length) task.commit = j.commit; // only a commit that passed can be merged (decision 0099)
    if (j.problems.length) task.problems = j.problems;
    if (j.pr) task.pr = j.pr;
    if (j.branch) task.branch = j.branch;
    await save(root, tasks);
    return task;
  });

// What GitHub says about a task's pull request (plan 0050). Under the lock it must still be in the state that was asked about.
export const settleTask = (root: string, id: string, from: ClaudeTask["state"], change: Partial<Pick<ClaudeTask, "state" | "merged" | "behind" | "mergedAt" | "mergedBy" | "fresh" | "problems" | "mainAt" | "note" | "ask">>): Promise<ClaudeTask | undefined> =>
  serial(root, async () => {
    const tasks = await readTasks(root);
    const task = tasks.find((t) => t.id === id);
    if (task?.state !== from) return undefined;
    Object.assign(task, change, change.state ? { updated: Date.now() } : {});
    await save(root, tasks);
    return task;
  });

// own: only Rigora sets it; rigora_task has no such field.
export type TaskReport = { own?: boolean; start?: boolean; steps?: string[]; step?: number; done?: boolean; pr?: string; branch?: string; failed?: string; deploy?: string[]; changed?: string[] };

// What a client tells about a task. A stopped or finished task does not change: the answer says so.
export const reportTask = (root: string, id: string, report: TaskReport, client?: string): Promise<{ task: ClaudeTask; closed?: "stopped" | "finished" }> =>
  serial(root, () => reportOne(root, id, report, client));
async function reportOne(root: string, id: string, report: TaskReport, client?: string): Promise<{ task: ClaudeTask; closed?: "stopped" | "finished" }> {
  const tasks = await readTasks(root);
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`No task ${id}. Without task, rigora_task gives the open tasks.`);
  if (task.state === "stopped") return { task, closed: "stopped" };
  if (FINISHED.has(task.state)) return { task, closed: "finished" };
  if (task.planFirst && client && !report.own) throw new Error("The user wants to see a plan first. Rigora starts this task itself.");
  if (report.start || report.steps) {
    Object.assign(task, { state: "run", done: 0, ...(report.steps ? { steps: report.steps.map(oneLine) } : {}) });
    delete task.note; // a wait note no longer applies
  }
  if (typeof report.step === "number") Object.assign(task, { state: "run", done: Math.max(0, Math.min(report.step, task.steps?.length ?? report.step)) });
  if (report.branch && !task.own) task.branch = oneLine(report.branch);
  if (report.own) task.own = true;
  if (report.deploy) task.deploy = report.deploy.map(oneLine).slice(0, 8);
  if (report.changed) task.changed = report.changed.map(oneLine).slice(0, 8);
  // In a run Rigora started, done means Rigora checks it first (plan 0048).
  if (report.done) Object.assign(task, { state: task.own ? "check" : task.checks && task.note ? "draft" : report.pr ? "pr" : "done", done: task.steps?.length ?? task.done, ...(report.pr ? { pr: oneLine(report.pr) } : {}) });
  if (report.done) for (const k of ["ask", "before"] as const) delete task[k];
  if (report.failed) Object.assign(task, { state: "failed", note: oneLine(report.failed) });
  Object.assign(task, { updated: Date.now(), ...(client ? { client } : {}) });
  await save(root, tasks);
  return { task };
}

const STATE: Record<ClaudeTask["state"], string> = { queue: "waiting", run: "running", plan: "plan ready, the user is next", check: "Rigora runs the checks", draft: "draft, the user is next", pr: "ready for review", done: "done", failed: "failed", stopped: "stopped by the user" };

export function formatTask(t: ClaudeTask): string {
  const steps = t.steps?.length ? ` · step ${Math.min((t.done ?? 0) + 1, t.steps.length)} of ${t.steps.length}` : "";
  return `${t.id} · ${t.merged ? `merged${t.behind ? `, not in the user's folder yet (${t.behind})` : ""}` : STATE[t.state]}${t.state === "run" ? steps : ""}${t.fresh ? ` · ${t.fresh} new ${t.fresh === 1 ? "commit" : "commits"}, not checked` : ""} · ${t.title}${t.pr ? ` · ${t.pr}` : ""}${t.note ? ` · ${t.note}` : ""}`;
}

// Short answer: the open tasks first (running, then waiting, oldest first), then up to 5 finished ones.
export function formatTasks(tasks: ClaudeTask[]): string {
  const open = tasks.filter((t) => OPEN.has(t.state)).sort((a, b) => (a.state === "run" ? 0 : 1) - (b.state === "run" ? 0 : 1) || a.created - b.created);
  const closed = tasks.filter((t) => !OPEN.has(t.state) && t.state !== "stopped").sort((a, b) => b.updated - a.updated).slice(0, 5);
  if (!open.length && !closed.length) return "No tasks. Open one with rigora_task open when you start on what the user asked.";
  const next = open.find((t) => t.state === "queue" && !t.planFirst);
  return [
    `${open.length} open task${open.length === 1 ? "" : "s"}${next ? `; next: ${next.id} (call rigora_task with task "${next.id}" for its prompt)` : ""}.`,
    ...open.map(formatTask),
    ...(closed.length ? ["Finished:", ...closed.map(formatTask)] : []),
  ].join("\n");
}
