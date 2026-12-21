import type { ClaudeTask, Project, TaskCheck } from "@rigora/protocol";
import { Button, PanelSkeleton } from "@rigora/ui";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { claudeLink, continuePrompt, isOurs, isPackageIssue, isPackageTask, newTaskId, stemOf } from "@rigora/mcp/task-prompt";
import { loadSettings } from "./appSettings.ts";
import { openClaude, openUrl } from "./editor.ts";
import { ago } from "./Git.tsx";
import { askForNotices, mayAsk } from "./notifications.ts";
import { call } from "./sidecar.ts";

// Taken bij Claude (plan 0029): tasks sent with Naar Claude; the client reports progress through rigora_task.
export type TasksLoad = { state: "loading" } | { state: "ready"; tasks: ClaudeTask[] } | { state: "error"; message: string };

const POLL = 3000; // the MCP server writes the file from another process, so the app looks again every few seconds
const ORDER: Record<ClaudeTask["state"], number> = { run: 0, check: 1, queue: 2, plan: 3, draft: 4, pr: 5, failed: 6, done: 7, stopped: 8 };
export const STATE_LABEL: Record<ClaudeTask["state"], string> = { run: "Running", check: "Rigora is checking", queue: "Queued", plan: "Plan ready", draft: "Your turn", pr: "Ready for review", done: "Done", failed: "Failed", stopped: "Stopped" };
export const labelOf = (t: Pick<ClaudeTask, "state" | "merged" | "fresh">) => (t.merged ? "Merged" : t.state === "pr" && t.fresh ? `Not checked · ${t.fresh} new ${t.fresh === 1 ? "commit" : "commits"}` : STATE_LABEL[t.state]);
// Merged but not in the user's folder: something to do, so above a failed task.
const orderOf = (t: ClaudeTask) => (t.behind ? ORDER.pr : ORDER[t.state]);

// Model and effort for the runs the sidecar starts (plan 0048); it cannot read the webview's storage.
export const tellRunOptions = () => {
  const { model, effort, review } = loadSettings();
  return call("tasks.options", { model, effort, review });
};

// Opens a task's own page, from anywhere a task or its chip shows (plan 0068). App gives the way.
export const OpenTask = createContext<(id: string) => void>(() => {});

export function useTasks(project?: Project) {
  const [load, setLoad] = useState<TasksLoad>({ state: "loading" });
  const refresh = useCallback(
    () =>
      call<ClaudeTask[]>("tasks.get").then(
        (tasks) => {
          const next = [...tasks].sort((a, b) => orderOf(a) - orderOf(b) || b.updated - a.updated);
          // Same tasks: keep the old object, so the 3 s poll does not re-render the screen.
          setLoad((prev) => (prev.state === "ready" && JSON.stringify(prev.tasks) === JSON.stringify(next) ? prev : { state: "ready", tasks: next }));
        },
        (error: Error) => setLoad({ state: "error", message: error.message }),
      ),
    [],
  );
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL);
    return () => clearInterval(timer);
  }, [project?.path, refresh]);
  const [sending, setSending] = useState(false);
  const send = async (title: string, prompt: string, issues: string[] = [], planFirst = false) => {
    const id = newTaskId();
    setSending(true);
    try {
      await call<ClaudeTask>("tasks.add", { id, title, prompt, issues, planFirst });
      await refresh();
      return id;
    } finally {
      setSending(false);
    }
  };
  const stop = (id: string) => call("tasks.stop", { id }).then(refresh);
  const retry = (id: string) => call("tasks.retry", { id }).then(refresh);
  const check = (id: string) => call("tasks.check", { id }).then(refresh);
  return { load, send, stop, retry, check, sending };
}

// The task of an issue that is not merged or stopped, for the chip that replaces its Naar Claude button.
// A failed one stays, so the issue does not look unsent; Try again is in the list of tasks.
// A merged one stays until the user's folder has the merge, because the issues come from that folder. Not for leaks in a task
// that was not about packages: it may have left them.
export const taskOf = (load: TasksLoad, key: string | string[]) => {
  const keys = [key].flat();
  const open = (t: ClaudeTask, k: string) => (t.behind || t.state === "pr" ? !isPackageIssue(k) || isPackageTask(t) : t.state !== "done" && t.state !== "stopped");
  return load.state === "ready" ? load.tasks.find((t) => keys.some((k) => t.issues.some((i) => stemOf(i) === stemOf(k)) && open(t, k))) : undefined;
};
// Packages change together on one lockfile, so a second task waits until this one is merged or gone.
export const packageTaskOf = (load: TasksLoad) => (load.state === "ready" ? load.tasks.find((t) => isPackageTask(t) && t.state !== "failed" && t.state !== "done" && t.state !== "stopped") : undefined);
const MISSING = "not in your folder yet";
// Why nothing of this list can be sent, for a button that is off.
export const whyNot = (load: TasksLoad, keys: string[]) => {
  const tasks = keys.flatMap((k) => taskOf(load, k) ?? []);
  const merged = tasks.find((t) => t.behind);
  if (tasks.some((t) => t.state === "failed")) return "The task for this failed. Click Try again.";
  if (tasks.some((t) => t.state === "pr" || t.state === "plan" || t.state === "draft")) return "Everything is sent; a task waits for you.";
  return merged ? `Merged, but ${MISSING}.` : tasks.length ? "Everything is already sent to Claude." : "There is nothing to send.";
};
const chipLabel = (t: ClaudeTask) => (t.state === "run" ? `Claude running${t.steps?.length ? ` · ${progress(t)}` : ""}` : t.state === "failed" ? "Claude failed" : labelOf(t));
// What the user does next with a task; none: it runs or waits by itself.
export const nextOf = (t: ClaudeTask) => (t.state === "plan" ? "Read plan" : t.state === "pr" ? "Review fix" : t.state === "draft" ? "Open task" : undefined);
// Failed: Try again right on the issue, so it is not only in the list of tasks above a long list.
export function TaskChip({ task, onRetry }: { task: ClaudeTask; onRetry?: (id: string) => Promise<unknown> }) {
  const open = useContext(OpenTask);
  if (task.state === "failed" && onRetry)
    return (
      <Button variant="ghost" className="min-w-26 gap-2" aria-label={`Claude failed, try again: ${task.title}`} onPress={() => onRetry(task.id).catch(console.error)}>
        <TaskDot state="failed" />
        Try again
      </Button>
    );
  return (
    <span className="flex min-w-26 shrink-0 items-center gap-2 text-(length:--text-sm) text-fg-2">
      <button type="button" title={task.behind && `Merged, ${MISSING}`} aria-label={`${chipLabel(task)}: ${task.title}`} onClick={() => open(task.id)} className={link}>
        <TaskDot state={task.state} />
        {chipLabel(task)}
      </button>
      {nextOf(task) && (
        <Button aria-label={`${nextOf(task)}: ${task.title}`} onPress={() => open(task.id)}>
          {nextOf(task)}
        </Button>
      )}
    </span>
  );
}
const link = "flex cursor-pointer items-center gap-2 rounded-(--radius-sm) border-0 bg-transparent p-0 text-left text-(length:--text-sm) text-inherit outline-none hover:text-fg hover:underline focus-visible:ring-2 focus-visible:ring-accent-4";

// A button that is off says why: on hover, and as text for a screen reader. The button itself gets no hover while it is off.
function WithWhy({ why, children }: { why?: string; children: ReactNode }) {
  return (
    <span title={why} className={why ? "[&_button]:pointer-events-none" : undefined}>
      {children}
      {why && <span className="sr-only">{why}</span>}
    </span>
  );
}

// Naar Claude: always a task that Rigora starts, and Verstuurd when it is in the queue. A button that only copies says Kopieer opdracht (decision 0080).
export function SendButton({
  tasks,
  title,
  prompt,
  issues,
  why,
  onFail,
  children = "Send to Claude",
  ...button
}: {
  tasks: Pick<ReturnType<typeof useTasks>, "load" | "send" | "sending">; // still loading: off, or what Claude already has is sent twice
  title: string;
  prompt: () => string;
  issues: string[];
  why?: string;
  onFail: (message?: string) => void;
  children?: string;
  variant?: "primary" | "secondary";
  className?: string;
  "aria-label"?: string;
}) {
  const [sent, setSent] = useState(false);
  const send = () =>
    tasks.send(title, prompt(), issues).then(
      () => (onFail(), setSent(true), setTimeout(() => setSent(false), 1500)),
      (error: Error) => onFail(error.message),
    );
  return (
    <WithWhy why={why}>
      <Button {...button} isDisabled={!!why || tasks.sending || tasks.load.state === "loading"} onPress={send}>
        {sent ? "Sent" : children}
      </Button>
    </WithWhy>
  );
}

export function TaskDot({ state }: { state: ClaudeTask["state"] }) {
  const style = {
    run: "orbit-dot bg-tile",
    check: "orbit-dot bg-tile",
    plan: "bg-warning-fg",
    draft: "bg-warning-fg",
    queue: "shadow-[inset_0_0_0_1.5px_var(--color-fg-3)]",
    pr: "bg-live-fg",
    done: "bg-live-fg",
    failed: "bg-error-fg",
    stopped: "shadow-[inset_0_0_0_1.5px_var(--color-fg-3)]",
  }[state];
  return <span role="img" aria-label={STATE_LABEL[state]} className={`inline-block size-2 shrink-0 rounded-full ${style}`} />;
}

// The MCP client names itself ("claude-code", "codex-mcp-client"); show the product name.
export const clientLabel = (client?: string) => (!client ? "Claude" : /claude/i.test(client) ? "Claude Code" : /codex/i.test(client) ? "Codex" : /cursor/i.test(client) ? "Cursor" : client);
export const prLabel = (pr: string) => `PR #${pr.match(/(\d+)\/?$/)?.[1] ?? pr.replace(/^#/, "")}`;
export const progress = (t: ClaudeTask) => (t.steps?.length ? `step ${Math.min((t.done ?? 0) + 1, t.steps.length)} of ${t.steps.length}` : "started");
// "lint, test and build green"; a check that was red before the task is named, so green never hides it.
export const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
export const checksOf = (t: ClaudeTask) => {
  const names = (pick: (c: TaskCheck) => boolean) => (t.checks ?? []).filter(pick).map((c) => c.name);
  const [green, old] = [names((c) => c.ok), names((c) => !c.ok && !!c.before)];
  return [green.length && `${list(green)} green`, old.length && `${list(old)} already failed`].filter(Boolean).join(", ");
};
const subOf = (t: ClaudeTask) =>
  (t.state === "check"
    ? [t.branch, t.note]
    : [t.state !== "queue" && clientLabel(t.client), t.branch, t.state === "run" ? progress(t) : t.state === "queue" ? (t.note ?? "waiting for Claude to start") : t.state === "failed" ? t.note : ago(t.updated), t.behind && MISSING, checksOf(t)]
  )
    .filter(Boolean)
    .join(" · ");

export function PrButton({ pr, className = "h-6 px-2.5" }: { pr: string; className?: string }) {
  return /^https?:\/\//.test(pr) ? (
    <Button className={className} onPress={() => openUrl(pr).catch(console.error)}>
      {prLabel(pr)}
    </Button>
  ) : (
    <span className="text-(length:--text-sm) text-live-fg">{prLabel(pr)}</span>
  );
}

// Verder in Claude Code (plan 0049): the prompt on the clipboard first, still inside the click (WebKit), then a session in the
// task's folder. Claude Code only fills the prompt in; the user sends it.
export function ResumeButton({ task, className = "h-6 px-2.5", variant = task.state === "draft" ? "primary" : "secondary", onFail }: { task: ClaudeTask; onFail: (message?: string) => void; className?: string; variant?: "primary" | "secondary" }) {
  return (
    <ClaudeCodeButton label={`Continue in Claude Code: ${task.title}`} variant={variant} className={className} onFail={onFail} prompt={() => continuePrompt(task)} folder={() => call<string>("tasks.folder", { id: task.id })}>
      Continue in Claude Code
    </ClaudeCodeButton>
  );
}
export function ClaudeCodeButton({ label, prompt: write, folder, onFail, children, ...button }: { label: string; prompt: () => string; folder: () => Promise<string>; onFail: (message?: string) => void; children: string; className?: string; variant?: "primary" | "secondary" }) {
  const [done, setDone] = useState<string>();
  const go = async () => {
    onFail(undefined);
    const prompt = write();
    const { resume } = loadSettings();
    const copied = await navigator.clipboard.writeText(prompt).then(() => true, () => false);
    try {
      if (resume !== "copy") await openClaude(claudeLink(resume, await folder(), prompt));
      else if (!copied) throw new Error("Copy failed");
      setDone(resume === "copy" ? "Copied" : "Opened");
      setTimeout(() => setDone(undefined), 1500);
    } catch (e) {
      onFail(resume === "copy" ? "Copy failed. Try again." : `Could not open Claude Code${copied ? "; the prompt is on your clipboard" : ""}. Choose another place in Settings > AI tools. (${e instanceof Error ? e.message : String(e)})`);
    }
  };
  return (
    <Button {...button} aria-label={label} onPress={() => void go()}>
      {done ?? children}
    </Button>
  );
}

// Update folder (decision 0100): adds the merged work, or says why it cannot.
export function UpdateFolderButton({ onFail, onDone, className, variant }: { onFail: (message?: string) => void; onDone?: () => void; className?: string; variant?: "primary" | "secondary" }) {
  const [state, setState] = useState<"busy" | "done">();
  const go = () => {
    onFail(undefined);
    setState("busy");
    call<number>("git.update").then(
      () => (setState("done"), setTimeout(() => setState(undefined), 2000), onDone?.()),
      (e: Error) => (setState(undefined), onFail(e.message)),
    );
  };
  return (
    <Button variant={variant} className={className} isDisabled={!!state} onPress={go}>
      {state === "busy" ? "Updating…" : state === "done" ? "Up to date" : "Update folder"}
    </Button>
  );
}

// Asked once, after the first task: Claude works for minutes, and the user is somewhere else by then.
function AskNotices() {
  const [ask, setAsk] = useState(mayAsk);
  const [failed, setFailed] = useState<string>();
  if (!ask) return null;
  const answer = (on: boolean) => askForNotices(on).then(() => setAsk(false), (e: Error) => setFailed(e.message));
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5 text-(length:--text-sm)">
      <span className={`min-w-0 flex-1 ${failed ? "text-error-fg" : "text-fg-2"}`}>{failed ?? "Send you a notification when Claude is done or needs you?"}</span>
      <Button variant="ghost" className="h-6 px-2" onPress={() => void answer(false)}>
        No
      </Button>
      <Button className="h-6 px-2.5" onPress={() => void answer(true)}>
        Turn on
      </Button>
    </div>
  );
}

// One spoken line when a task changes, for a screen reader; the screen itself shows it as a dot and a word.
export function TaskNews({ load }: { load: TasksLoad }) {
  const before = useRef<Map<string, string>>(undefined);
  const [news, setNews] = useState("");
  useEffect(() => {
    if (load.state !== "ready") return;
    const now = new Map(load.tasks.map((t) => [t.id, labelOf(t)]));
    const changed = before.current && load.tasks.filter((t) => before.current!.get(t.id) !== now.get(t.id));
    before.current = now;
    if (changed?.length) setNews(changed.map((t) => `${labelOf(t)}: ${t.title}`).join(". "));
  }, [load]);
  return (
    <div role="status" className="sr-only">
      {news}
    </div>
  );
}

const summaryOf = (tasks: ClaudeTask[]) => {
  const n = (s: ClaudeTask["state"]) => tasks.filter((t) => t.state === s).length;
  return [n("run") && `${n("run")} running`, n("check") && `${n("check")} being checked`, n("queue") && `${n("queue")} queued`, n("draft") + n("plan") && `${n("draft") + n("plan")} waiting for you`, n("pr") && `${n("pr")} ready for review`].filter(Boolean).join(" · ");
};
const EMPTY = "Nothing with Claude. Send to Claude sends an issue as a task to Claude Code or Codex.";

// Issues board, "Claude tasks": every task with its state, Stoppen while it waits or runs, the PR when it is done.
type Act = (id: string) => Promise<unknown>;
export function TasksSection({ load, onStop, onRetry, onCheck }: { load: TasksLoad; onStop: Act; onRetry: Act; onCheck: Act }) {
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  const [log, setLog] = useState<string>();
  const openTask = useContext(OpenTask);
  const tasks = load.state === "ready" ? load.tasks : [];
  const act = (t: ClaudeTask, label: string, run: Act) => (
    <Button variant="ghost" className="h-6 px-2" aria-label={`${label}: ${t.title}`} onPress={() => (setFailed(undefined), run(t.id).catch((e: Error) => setFailed({ id: t.id, message: e.message })))}>
      {label}
    </Button>
  );
  return (
    <section aria-label="Claude tasks" className="shrink-0 overflow-hidden rounded-(--radius-md) border border-line bg-bg">
      <div className="flex items-baseline gap-2 px-4 pt-3 pb-2">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">Claude tasks</h2>
        <span className="text-(length:--text-sm) text-fg-2 tabular-nums">{summaryOf(tasks)}</span>
      </div>
      {load.state === "loading" ? (
        <div className="px-4 pb-3">
          <PanelSkeleton />
        </div>
      ) : load.state === "error" ? (
        <div role="alert" className="px-4 pb-3.5 text-(length:--text-sm) text-error-fg">
          {load.message}
        </div>
      ) : !tasks.length ? (
        <div className="px-4 pb-3.5 text-(length:--text-sm) text-fg-2">{EMPTY}</div>
      ) : (
        <ul className="m-0 list-none p-0">
          {tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2.5">
              <TaskDot state={t.state} />
              <div className="min-w-60 flex-1">
                <button type="button" onClick={() => openTask(t.id)} className="block max-w-full cursor-pointer truncate rounded-(--radius-sm) border-0 bg-transparent p-0 text-left font-medium text-fg outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4">
                  {t.title}
                </button>
                <div className="truncate text-(length:--text-sm) text-fg-2">{subOf(t)}</div>
                {t.state === "run" && !!t.steps?.length && (
                  <div aria-hidden="true" className="mt-1.5 h-[3px] max-w-60 rounded-full bg-surface">
                    <div className="h-full rounded-full bg-fg transition-[width] duration-400" style={{ width: `${Math.round(((t.done ?? 0) / t.steps.length) * 100)}%` }} />
                  </div>
                )}
                {failed?.id === t.id && (
                  <div role="alert" className="text-(length:--text-sm) text-error-fg">
                    {failed.message}
                  </div>
                )}
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
                <span className="text-(length:--text-sm) whitespace-nowrap text-fg-2">{labelOf(t)}</span>
                <LogButton task={t} open={log === t.id} onToggle={() => setLog(log === t.id ? undefined : t.id)} />
                {(t.state === "run" || t.state === "queue" || t.state === "check") && act(t, "Stop", onStop)}
                {["failed", "plan", "draft", "pr", "done"].includes(t.state) && act(t, "Remove", onStop)}
                {t.state === "failed" && act(t, "Try again", onRetry)}
                {(t.state === "draft" || (t.state === "pr" && isOurs(t))) && act(t, "Check again", onCheck)}
                {t.pr && <PrButton pr={t.pr} />}
                {(t.state === "draft" || t.state === "failed") && isOurs(t) && <ResumeButton task={t} onFail={(message) => setFailed(message ? { id: t.id, message } : undefined)} />}
                {t.behind && <UpdateFolderButton className="h-6 px-2.5" onFail={(message) => setFailed(message ? { id: t.id, message } : undefined)} />}
                {(t.state === "plan" || t.state === "pr") && (
                  <Button className="h-6 px-2.5" aria-label={`${nextOf(t)}: ${t.title}`} onPress={() => openTask(t.id)}>
                    {nextOf(t)}
                  </Button>
                )}
              </div>
              {t.state === "draft" && t.note && <div className="basis-full pl-5 text-(length:--text-sm) break-words">Open: {t.note}</div>}
              {!!t.deploy?.length && t.state !== "run" && (
                <div className="basis-full pl-5 text-(length:--text-sm)">
                  <div className="font-medium">Before the deploy</div>
                  <ul className="m-0 list-disc pl-4 text-fg-2">
                    {t.deploy.map((d) => (
                      <li key={d} className="break-words select-text">
                        {d}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {log === t.id && (
                <div className="basis-full">
                  <TaskLog task={t} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!!tasks.length && <AskNotices />}
    </section>
  );
}

// Log: what Claude says and does, the newest line at the bottom; read again every few seconds while the task runs.
export function TaskLog({ task }: { task: ClaudeTask }) {
  const [lines, setLines] = useState<string[]>();
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => call<string[]>("tasks.log", { id: task.id }).then((l) => (setLines((old) => (JSON.stringify(old) === JSON.stringify(l) ? old : l)), setError(undefined)), (e: Error) => setError(e.message));
    read();
    if (task.state !== "run" && task.state !== "check") return;
    const timer = setInterval(read, POLL);
    return () => clearInterval(timer);
  }, [task.id, task.state]);
  useEffect(() => void box.current?.scrollTo({ top: box.current.scrollHeight }), [lines]);
  return (
    <div ref={box} role="log" aria-label={`Log: ${task.title}`} className="mt-2 max-h-56 overflow-y-auto rounded-(--radius-sm) bg-bg px-3 py-2 font-(family-name:--font-mono) text-(length:--text-xs) leading-5 text-fg-2 select-text">
      {error ? (
        <div className="text-error-fg">{error}</div>
      ) : !lines ? (
        "…"
      ) : !lines.length ? (
        "No lines yet. Only tasks that Rigora starts itself have a log."
      ) : (
        lines.map((l, i) => (
          <div key={i} className="break-words">
            {l}
          </div>
        ))
      )}
    </div>
  );
}

function LogButton({ task, open, onToggle }: { task: ClaudeTask; open: boolean; onToggle: () => void }) {
  return (
    <Button variant="ghost" className="h-6 px-2" aria-expanded={open} aria-label={`Log: ${task.title}`} onPress={onToggle}>
      Log
    </Button>
  );
}

// Overzicht board, "Taken bij Claude": the running task with its steps and progress, then the others.
export function TasksCard({ load, onAll }: { load: TasksLoad; onAll: () => void }) {
  const tasks = load.state === "ready" ? load.tasks : [];
  const running = tasks.find((t) => t.state === "run");
  const rest = tasks.filter((t) => t !== running && (t.state !== "done" || t.behind)).slice(0, 3);
  const [log, setLog] = useState(false);
  const [problem, setProblem] = useState<string>();
  const open = useContext(OpenTask);
  useEffect(() => setLog(false), [running?.id]); // the next task starts closed
  return (
    <section className="flex min-w-0 flex-[1_1_320px] flex-col rounded-(--radius-md) border border-line bg-bg p-4">
      <div className="flex items-start justify-between pb-2">
        <div>
          <h2 className="m-0 text-(length:--text-ui) font-semibold">Claude tasks</h2>
          {summaryOf(tasks) && <div className="text-(length:--text-sm) text-fg-2">{summaryOf(tasks)}</div>}
        </div>
        <Button variant="ghost" onPress={onAll}>
          All
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 10h10M11 6l4 4-4 4" />
          </svg>
        </Button>
      </div>
      {load.state === "loading" ? (
        <PanelSkeleton />
      ) : load.state === "error" ? (
        <div className="py-6 text-center text-(length:--text-sm) text-fg-2">{load.message}</div>
      ) : !tasks.length ? (
        <div className="py-6 text-center text-(length:--text-sm) text-fg-2">{EMPTY}</div>
      ) : (
        <>
          {running && (
            <div className="rounded-(--radius-sm) bg-surface p-3.5">
              <div className="flex items-center gap-3">
                <span aria-label="Running" role="img" className="orbit grid size-10 shrink-0 place-items-center rounded-(--radius-md) bg-bg">
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                    <path d="M10 2.5c.6 3.8 2.7 5.9 6.5 6.5-3.8.6-5.9 2.7-6.5 6.5-.6-3.8-2.7-5.9-6.5-6.5 3.8-.6 5.9-2.7 6.5-6.5z" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="shimmer truncate font-semibold">{running.title}</div>
                  <div className="truncate text-(length:--text-sm) text-fg-2">{[running.branch, clientLabel(running.client), ago(running.created)].filter(Boolean).join(" · ")}</div>
                </div>
                <LogButton task={running} open={log} onToggle={() => setLog(!log)} />
              </div>
              {log && <TaskLog task={running} />}
              {!!running.steps?.length && (
                <>
                  <ol className="m-0 mt-3 list-none space-y-1.5 p-0 pl-1">
                    {running.steps.map((s, i) => {
                      const done = i < (running.done ?? 0);
                      const now = i === (running.done ?? 0);
                      return (
                        <li key={i} className={`flex items-center gap-2.5 text-(length:--text-sm) ${now ? "text-fg" : "text-fg-2"}`}>
                          <span aria-label={done ? "Done" : now ? "Running" : "To do"} role="img" className={`inline-block size-3 shrink-0 rounded-full ${done ? "bg-live-fg" : now ? "shadow-[inset_0_0_0_1.5px_var(--color-fg)]" : "shadow-[inset_0_0_0_1.5px_var(--color-fg-3)]"}`} />
                          {s}
                        </li>
                      );
                    })}
                  </ol>
                  <div className="mt-3 flex items-center gap-2.5">
                    <div aria-hidden="true" className="h-1.5 flex-1 rounded-full bg-bg">
                      <div className="h-full rounded-full bg-fg transition-[width] duration-400" style={{ width: `${Math.round(((running.done ?? 0) / running.steps.length) * 100)}%` }} />
                    </div>
                    <span className="text-(length:--text-sm) text-fg-2 tabular-nums">
                      {running.done ?? 0} of {running.steps.length}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}
          <ul className="m-0 mt-1.5 list-none p-0">
            {rest.map((t) => (
              <li key={t.id} className="flex items-center gap-2.5 px-1 py-2">
                <TaskDot state={t.state} />
                <span className="min-w-0 flex-1">
                  <button type="button" onClick={() => open(t.id)} className="block max-w-full cursor-pointer truncate rounded-(--radius-sm) border-0 bg-transparent p-0 text-left text-fg outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4">
                    {t.title}
                  </button>
                  {(t.behind || ((t.state === "check" || t.state === "draft") && t.note)) && <span className="block truncate text-(length:--text-sm) text-fg-2">{t.behind ? MISSING : t.note}</span>}
                </span>
                {t.behind ? (
                  <UpdateFolderButton className="h-6 px-2.5" onFail={setProblem} />
                ) : nextOf(t) ? (
                  <Button className="h-6 px-2.5" aria-label={`${nextOf(t)}: ${t.title}`} onPress={() => open(t.id)}>
                    {nextOf(t)}
                  </Button>
                ) : <span className="text-(length:--text-sm) text-fg-2">{labelOf(t)}</span>}
              </li>
            ))}
          </ul>
          {problem && (
            <div role="alert" className="px-1 text-(length:--text-sm) text-error-fg">
              {problem}
            </div>
          )}
        </>
      )}
    </section>
  );
}
