import type { ClaudeTask, Project, TaskCheck } from "@rigora/protocol";
import { Button, PanelSkeleton } from "@rigora/ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { claudeLink, continuePrompt, isOurs, isPackageIssue, isPackageTask, newTaskId, taskPrompt } from "@rigora/mcp/task-prompt";
import { loadSettings } from "./appSettings.ts";
import { openClaude, openUrl } from "./editor.ts";
import { ago } from "./Git.tsx";
import { call } from "./sidecar.ts";

// Taken bij Claude (plan 0029): tasks sent with Naar Claude; the client reports progress through rigora_task.
export type TasksLoad = { state: "loading" } | { state: "ready"; tasks: ClaudeTask[] } | { state: "error"; message: string };

const POLL = 3000; // the MCP server writes the file from another process, so the app looks again every few seconds
const ORDER: Record<ClaudeTask["state"], number> = { run: 0, check: 1, queue: 2, draft: 3, pr: 4, failed: 5, done: 6, stopped: 7 };
export const STATE_LABEL: Record<ClaudeTask["state"], string> = { run: "Bezig", check: "Rigora controleert", queue: "In wachtrij", draft: "Jij bent aan zet", pr: "Klaar voor review", done: "Klaar", failed: "Mislukt", stopped: "Gestopt" };
const labelOf = (t: ClaudeTask) => (t.merged ? "Gemerged" : STATE_LABEL[t.state]);
// Merged but not in the user's folder: something to do, so above a failed task.
const orderOf = (t: ClaudeTask) => (t.behind ? ORDER.pr : ORDER[t.state]);

// Model and effort for the runs the sidecar starts (plan 0048); it cannot read the webview's storage.
export const tellRunOptions = () => {
  const { model, effort, review } = loadSettings();
  return call("tasks.options", { model, effort, review });
};

// pulls: also ask GitHub about open pull requests (at most once a minute); the sidebar only reads what is known.
export function useTasks(project?: Project, pulls = true) {
  const [load, setLoad] = useState<TasksLoad>({ state: "loading" });
  const refresh = useCallback(
    () =>
      call<ClaudeTask[]>("tasks.get", { pulls }).then(
        (tasks) => {
          const next = [...tasks].sort((a, b) => orderOf(a) - orderOf(b) || b.updated - a.updated);
          // Same tasks: keep the old object, so the 3 s poll does not re-render the screen.
          setLoad((prev) => (prev.state === "ready" && JSON.stringify(prev.tasks) === JSON.stringify(next) ? prev : { state: "ready", tasks: next }));
        },
        (error: Error) => setLoad({ state: "error", message: error.message }),
      ),
    [pulls],
  );
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL);
    return () => clearInterval(timer);
  }, [project?.path, refresh]);
  // Copies the prompt too, still inside the click (WebKit only allows that): without Claude Code the user pastes it.
  // A copy that fails does not hold the task back.
  const [sending, setSending] = useState(false);
  const send = async (title: string, prompt: string, issues: string[] = []) => {
    const id = newTaskId();
    setSending(true);
    try {
      await navigator.clipboard.writeText(taskPrompt({ id, prompt })).catch(() => {});
      await call<ClaudeTask>("tasks.add", { id, title, prompt, issues });
      await refresh();
    } finally {
      setSending(false);
    }
  };
  const stop = (id: string) => call("tasks.stop", { id }).then(refresh);
  const retry = (id: string) => call("tasks.retry", { id }).then(refresh);
  const check = (id: string) => call("tasks.check", { id }).then(refresh);
  return { load, send, stop, retry, check, sending };
}

// The task of an issue that is not finished (waiting, running, checked, a draft or failed), for the chip that replaces its Naar Claude button.
// A failed one stays, so the issue does not look unsent; Opnieuw is in the Bij Claude list.
// A merged one stays until the user's folder has the merge, because the issues come from that folder. Not for leaks in a task
// that was not about packages: it may have left them.
export const taskOf = (load: TasksLoad, key: string | string[]) => {
  const keys = [key].flat();
  const open = (t: ClaudeTask, k: string) => (t.behind ? !isPackageIssue(k) || isPackageTask(t) : t.state !== "pr" && t.state !== "done" && t.state !== "stopped");
  return load.state === "ready" ? load.tasks.find((t) => keys.some((k) => t.issues.includes(k) && open(t, k))) : undefined;
};
// Packages change together on one lockfile, so a second task waits until this one is merged or gone.
export const packageTaskOf = (load: TasksLoad) => (load.state === "ready" ? load.tasks.find((t) => isPackageTask(t) && t.state !== "failed" && t.state !== "done" && t.state !== "stopped") : undefined);
const missing = (t: ClaudeTask) => `nog niet in je map, haal ${t.behind} binnen`;
// Why nothing of this list can be sent, for a button that is off.
export const whyNot = (load: TasksLoad, keys: string[]) => {
  const tasks = keys.flatMap((k) => taskOf(load, k) ?? []);
  const merged = tasks.find((t) => t.behind);
  if (tasks.some((t) => t.state === "failed")) return "De taak hiervoor is mislukt. Klik op Opnieuw.";
  return merged ? `Gemerged, maar ${missing(merged)}.` : tasks.length ? "Alles is al naar Claude gestuurd." : "Er is niets te versturen.";
};
const chipLabel = { run: "Claude bezig", check: "Rigora controleert", draft: "Jij bent aan zet", queue: "In wachtrij", failed: "Claude mislukt", done: "Gemerged" } as Partial<Record<ClaudeTask["state"], string>>;
// Mislukt: Opnieuw right on the issue, so it is not only in the Bij Claude list above a long list.
export function TaskChip({ task, onRetry }: { task: ClaudeTask; onRetry?: (id: string) => Promise<unknown> }) {
  if (task.state === "failed" && onRetry)
    return (
      <Button variant="ghost" className="min-w-26 gap-2" aria-label={`Claude mislukt, opnieuw: ${task.title}`} onPress={() => onRetry(task.id).catch(console.error)}>
        <TaskDot state="failed" />
        Opnieuw
      </Button>
    );
  return (
    <span title={task.behind && `Gemerged, ${missing(task)}`} className="flex min-w-26 shrink-0 items-center gap-2 text-(length:--text-sm) text-fg-2">
      <TaskDot state={task.state} />
      {chipLabel[task.state]}
    </span>
  );
}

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
  children = "Naar Claude",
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
        {sent ? "Verstuurd" : children}
      </Button>
    </WithWhy>
  );
}

export function TaskDot({ state }: { state: ClaudeTask["state"] }) {
  const style = {
    run: "orbit-dot bg-tile",
    check: "orbit-dot bg-tile",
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
const prLabel = (pr: string) => `PR #${pr.match(/(\d+)\/?$/)?.[1] ?? pr.replace(/^#/, "")}`;
export const progress = (t: ClaudeTask) => (t.steps?.length ? `stap ${Math.min((t.done ?? 0) + 1, t.steps.length)} van ${t.steps.length}` : "gestart");
// "lint, test en build groen"; a check that was red before the task is named, so green never hides it.
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} en ${names.at(-1)}` : names[0]);
export const checksOf = (t: ClaudeTask) => {
  const names = (pick: (c: TaskCheck) => boolean) => (t.checks ?? []).filter(pick).map((c) => c.name);
  const [green, old] = [names((c) => c.ok), names((c) => !c.ok && !!c.before)];
  return [green.length && `${list(green)} groen`, old.length && `${list(old)} faalde al`].filter(Boolean).join(", ");
};
const subOf = (t: ClaudeTask) =>
  (t.state === "check"
    ? [t.branch, t.note]
    : [t.state !== "queue" && clientLabel(t.client), t.branch, t.state === "run" ? progress(t) : t.state === "queue" ? (t.note ?? "wacht tot Claude begint") : t.state === "failed" ? t.note : ago(t.updated), t.behind && missing(t), checksOf(t)]
  )
    .filter(Boolean)
    .join(" · ");

function PrButton({ pr }: { pr: string }) {
  return /^https?:\/\//.test(pr) ? (
    <Button className="h-6 px-2.5" onPress={() => openUrl(pr).catch(console.error)}>
      {prLabel(pr)}
    </Button>
  ) : (
    <span className="text-(length:--text-sm) text-live-fg">{prLabel(pr)}</span>
  );
}

// Verder in Claude Code (plan 0049): the prompt on the clipboard first, still inside the click (WebKit), then a session in the
// task's folder. Claude Code only fills the prompt in; the user sends it.
function ResumeButton({ task, onFail }: { task: ClaudeTask; onFail: (message?: string) => void }) {
  const [done, setDone] = useState<string>();
  const go = async () => {
    onFail(undefined);
    const prompt = continuePrompt(task);
    const { resume } = loadSettings();
    const copied = await navigator.clipboard.writeText(prompt).then(() => true, () => false);
    try {
      if (resume !== "copy") await openClaude(claudeLink(resume, await call<string>("tasks.folder", { id: task.id }), prompt));
      else if (!copied) throw new Error("Kopiëren lukte niet");
      setDone(resume === "copy" ? "Gekopieerd" : "Geopend");
      setTimeout(() => setDone(undefined), 1500);
    } catch (e) {
      onFail(resume === "copy" ? "Kopiëren lukte niet. Probeer het opnieuw." : `Claude Code openen lukte niet${copied ? "; de prompt staat op je klembord" : ""}. Kies een andere plek in Instellingen > AI-tools. (${e instanceof Error ? e.message : String(e)})`);
    }
  };
  return (
    <Button variant={task.state === "draft" ? "primary" : "secondary"} className="h-6 px-2.5" aria-label={`Verder in Claude Code: ${task.title}`} onPress={() => void go()}>
      {done ?? "Verder in Claude Code"}
    </Button>
  );
}

const summaryOf = (tasks: ClaudeTask[]) => {
  const n = (s: ClaudeTask["state"]) => tasks.filter((t) => t.state === s).length;
  return [n("run") && `${n("run")} bezig`, n("check") && `${n("check")} in controle`, n("queue") && `${n("queue")} in wachtrij`, n("draft") && `${n("draft")} wacht${n("draft") === 1 ? "" : "en"} op jou`, n("pr") && `${n("pr")} klaar voor review`].filter(Boolean).join(" · ");
};
const EMPTY = "Niets bij Claude. Met Naar Claude stuur je een issue als taak naar Claude Code of Codex.";

// Issues board, "Bij Claude": every task with its state, Stoppen while it waits or runs, the PR when it is done.
type Act = (id: string) => Promise<unknown>;
export function TasksSection({ load, onStop, onRetry, onCheck }: { load: TasksLoad; onStop: Act; onRetry: Act; onCheck: Act }) {
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  const [log, setLog] = useState<string>();
  const tasks = load.state === "ready" ? load.tasks : [];
  const act = (t: ClaudeTask, label: string, run: Act) => (
    <Button variant="ghost" className="h-6 px-2" aria-label={`${label}: ${t.title}`} onPress={() => (setFailed(undefined), run(t.id).catch((e: Error) => setFailed({ id: t.id, message: e.message })))}>
      {label}
    </Button>
  );
  return (
    <section aria-label="Bij Claude" className="shrink-0 overflow-hidden rounded-(--radius-md) border border-line bg-bg">
      <div className="flex items-baseline gap-2 px-4 pt-3 pb-2">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">Bij Claude</h2>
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
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{t.title}</div>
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
              <span className="text-(length:--text-sm) whitespace-nowrap text-fg-2">{labelOf(t)}</span>
              <LogButton task={t} open={log === t.id} onToggle={() => setLog(log === t.id ? undefined : t.id)} />
              {(t.state === "run" || t.state === "queue" || t.state === "check") && act(t, "Stoppen", onStop)}
              {["failed", "draft", "pr", "done"].includes(t.state) && act(t, "Weghalen", onStop)}
              {t.state === "failed" && act(t, "Opnieuw", onRetry)}
              {(t.state === "draft" || (t.state === "pr" && isOurs(t))) && act(t, "Opnieuw controleren", onCheck)}
              {t.pr && <PrButton pr={t.pr} />}
              {(t.state === "draft" || t.state === "pr") && isOurs(t) && <ResumeButton task={t} onFail={(message) => setFailed(message ? { id: t.id, message } : undefined)} />}
              {t.state === "draft" && t.note && <div className="basis-full pl-5 text-(length:--text-sm) break-words">Open: {t.note}</div>}
              {!!t.deploy?.length && t.state !== "run" && (
                <div className="basis-full pl-5 text-(length:--text-sm)">
                  <div className="font-medium">Voor de deploy</div>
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
        "Nog geen regels. Alleen taken die Rigora zelf start hebben een log."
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
  useEffect(() => setLog(false), [running?.id]); // the next task starts closed
  return (
    <section className="flex min-w-0 flex-[1_1_320px] flex-col rounded-(--radius-md) border border-line bg-bg p-4">
      <div className="flex items-start justify-between pb-2">
        <div>
          <h2 className="m-0 text-(length:--text-ui) font-semibold">Taken bij Claude</h2>
          {summaryOf(tasks) && <div className="text-(length:--text-sm) text-fg-2">{summaryOf(tasks)}</div>}
        </div>
        <Button variant="ghost" onPress={onAll}>
          Alles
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
                <span aria-label="Bezig" role="img" className="orbit grid size-10 shrink-0 place-items-center rounded-(--radius-md) bg-bg">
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
                          <span aria-label={done ? "Klaar" : now ? "Bezig" : "Nog te doen"} role="img" className={`inline-block size-3 shrink-0 rounded-full ${done ? "bg-live-fg" : now ? "shadow-[inset_0_0_0_1.5px_var(--color-fg)]" : "shadow-[inset_0_0_0_1.5px_var(--color-fg-3)]"}`} />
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
                      {running.done ?? 0} van {running.steps.length}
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
                  <span className="block truncate">{t.title}</span>
                  {(t.behind || ((t.state === "check" || t.state === "draft") && t.note)) && <span className="block truncate text-(length:--text-sm) text-fg-2">{t.behind ? missing(t) : t.note}</span>}
                </span>
                {t.state === "draft" ? <ResumeButton task={t} onFail={setProblem} /> : t.pr && t.state === "pr" ? <PrButton pr={t.pr} /> : <span className="text-(length:--text-sm) text-fg-2">{labelOf(t)}</span>}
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
