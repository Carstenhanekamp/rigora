import type { ClaudeTask, GitFile, GitPlaces, Issue, Project, PullState } from "@rigora/protocol";
import { Badge, Button, Dialog, ErrorLine, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { isIssueKey, isOurs, keysOf, stemOf, titlesIn, TOO_LATE } from "@rigora/mcp/task-prompt";
import { useCallback, useEffect, useState } from "react";
import { openUrl } from "./editor.ts";
import { ago, Diff, type GitLoad } from "./Git.tsx";
import { explain } from "./issueText.ts";
import { card, field, Line, mono, Qa, Section, sub, Tick } from "./parts.tsx";
import { call } from "./sidecar.ts";
import { labelOf, list, prLabel, PrButton, ResumeButton, TaskLog, UpdateFolderButton } from "./Tasks.tsx";
import { standOf } from "./states.ts";

const POLL = 3000;
type Load = { state: "loading" } | { state: "ready"; task: ClaudeTask } | { state: "error"; message: string };

// The titles stand in the prompt as quoted data, so a problem that is solved still has its name.
export function solvesOf(task: Pick<ClaudeTask, "title" | "prompt" | "issues">, issues: Issue[]): string[] {
  const written = titlesIn(task.prompt);
  if (written.length) return written;
  const now = issues.filter((i) => keysOf(i).some((k) => task.issues.includes(k))).map((i) => i.title);
  return now.length ? now : [task.title];
}

type Step = { name: string; state: "ok" | "now" | "off" | "open"; note?: string };
// Where the work is, from found to live. live: true or false when Rigora can see it.
export function stepsOf(t: ClaudeTask, live?: boolean): Step[] {
  const { state } = t;
  const planning = !!t.planFirst;
  const built = !planning && ["check", "draft", "pr", "done"].includes(state);
  const checked = state === "pr" || state === "done";
  const turn = "Your turn";
  return [
    { name: "Sent", state: "ok", note: ago(t.created) },
    ...(t.plan || planning ? [{ name: "Planned", state: planning ? "now" : "ok", note: state === "plan" ? turn : planning ? labelOf(t) : "approved by you" } as const] : []),
    { name: "Built", state: built ? "ok" : planning ? "off" : state === "failed" || state === "stopped" ? "open" : "now", note: built || planning ? undefined : labelOf(t) },
    { name: "Checked", state: checked && !t.fresh ? "ok" : built ? (state === "draft" ? "open" : "now") : "off", note: !built || (checked && !t.fresh) ? (state === "pr" ? turn : undefined) : labelOf(t) },
    { name: "Merged", state: t.merged ? "ok" : "off", note: t.merged ? [t.mergedAt && standOf(t.mergedAt), t.mergedBy && `by ${t.mergedBy}`].filter(Boolean).join(" · ") : undefined },
    { name: "Live", state: live ? "ok" : t.merged && live === false ? "now" : "off", note: !t.merged || live ? undefined : live === false ? "Not live yet" : "Rigora cannot see this" },
  ];
}

function Strip({ steps }: { steps: Step[] }) {
  return (
    <ol className={`m-0 flex shrink-0 list-none flex-wrap overflow-hidden p-0 ${card}`}>
      {steps.map((s, i) => (
        <li key={s.name} aria-current={s.state === "now" ? "step" : undefined} className={`flex min-w-28 flex-1 items-start gap-2 px-3.5 py-2.5 ${i ? "border-l border-line" : ""}`}>
          {s.state === "now" ? (
            <svg role="img" aria-label="Now" width="16" height="16" viewBox="0 0 16 16" className="mt-px shrink-0">
              <circle cx="8" cy="8" r="6" fill="none" stroke="var(--text)" strokeWidth="1.8" />
              <circle cx="8" cy="8" r="2.6" fill="var(--text)" />
            </svg>
          ) : (
            <Tick state={s.state} />
          )}
          <div className="min-w-0">
            <div className={s.state === "off" ? "text-fg-2" : "font-medium"}>{s.name}</div>
            {s.note && <div className="text-(length:--text-xs) text-fg-2">{s.note}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// What Rigora found out itself, apart from what Claude says. Also what it did not look at.
function proofOf(t: ClaudeTask, preview?: string): { state: "ok" | "open" | "off"; text: string; note?: string }[] {
  const n = (s: string) => t.problems?.filter((p) => p.state === s).length ?? 0;
  const all = t.problems?.length ?? 0;
  const where = t.merged && t.mainAt ? `Checked on what was merged, ${standOf(t.mainAt)}` : "Rigora looked again on this branch, the same way it found the problem";
  const checks = (t.checks ?? []).filter((c) => c.name !== "second review");
  const names = (ok: boolean, before?: boolean) => checks.filter((c) => c.ok === ok && !!c.before === !!before).map((c) => c.name);
  const review = t.checks?.find((c) => c.name === "second review");
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  return [
    ...(n("gone") ? [{ state: "ok" as const, text: n("gone") === all ? (all === 1 ? "The problem is no longer detected" : `All ${all} problems are no longer detected`) : `${n("gone")} of ${all} problems are no longer detected`, note: where }] : []),
    ...(n("open") ? [{ state: "open" as const, text: `${n("open")} ${n("open") === 1 ? "problem is" : "problems are"} still found`, note: where }] : []),
    ...(names(true).length ? [{ state: "ok" as const, text: `${cap(list(names(true)))} ${names(true).length === 1 ? "passes" : "pass"}` }] : []),
    ...(names(false).length ? [{ state: "open" as const, text: `${cap(list(names(false)))} ${names(false).length === 1 ? "fails" : "fail"}` }] : []),
    ...(names(false, true).length ? [{ state: "off" as const, text: `${cap(list(names(false, true)))} already failed before this task` }] : []),
    ...(review ? [review.ok ? { state: "ok" as const, text: "A second Claude read the change and found nothing blocking" } : { state: "open" as const, text: "A second Claude found something", note: t.note }] : []),
    ...(n("later") ? [{ state: "off" as const, text: `${n("later")} ${n("later") === 1 ? "problem" : "problems"} cannot be checked here`, note: "This shows on the live site, on GitHub, in the history of the project, or only in files you did not push" }] : []),
    ...(!review && t.checks ? [{ state: "off" as const, text: "Not checked: a second look at the code", note: "Switch on the second review in Settings › AI tools" }] : []),
    ...(!t.merged ? [{ state: "off" as const, text: "Not checked: the site in a browser", note: preview ? "Open the preview and try the part that changed" : undefined }] : []),
  ];
}

// One task from found to live (plan 0068): the plan, what changed, how Rigora knows, and the merge.
export function FixPage({ project, id, git, issues, onBack, onChange }: { project: Project; id: string; git: GitLoad; issues: Issue[]; onBack: () => void; onChange: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [live, setLive] = useState<boolean>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState(false);
  const refresh = useCallback(
    () =>
      call<ClaudeTask | null>("tasks.one", { id }).then(
        (t) => setLoad((old) => (t ? (old.state === "ready" && JSON.stringify(old.task) === JSON.stringify(t) ? old : { state: "ready", task: t }) : { state: "error", message: "This task is not in the list any more." })),
        (e: Error) => setLoad({ state: "error", message: e.message }),
      ),
    [id],
  );
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, POLL);
    return () => clearInterval(timer);
  }, [refresh]);
  const t = load.state === "ready" ? load.task : undefined;
  const merged = t?.merged;
  useEffect(() => {
    if (!merged || live) return;
    const read = () => call<Record<string, boolean>>("tasks.live").then((l) => setLive(l[id]), () => {});
    void read();
    const timer = setInterval(read, 60_000);
    return () => clearInterval(timer);
  }, [merged, live, id]);
  const run = async (method: string, params: object = {}) => {
    setBusy(true);
    setFailed(undefined);
    await call(method, { id, ...params }).then(refresh, (e: Error) => setFailed(e.message));
    setBusy(false);
  };
  const crumbs = [project.name, "Issues", t?.title ?? "Task"];
  const back = <Button onPress={onBack}>Back to Issues</Button>;

  if (!t)
    return (
      <>
        <TopBar crumbs={crumbs}>{back}</TopBar>
        <Panel title="Task">
          {load.state === "error" ? (
            <PanelState error title="Could not open this task" text={load.message}>
              {back}
            </PanelState>
          ) : (
            <PanelSkeleton />
          )}
        </Panel>
      </>
    );

  const branch = git.state === "ready" ? git.git?.branches.find((b) => b.name === t.branch) : undefined;
  const ours = isOurs(t);
  const active = t.state === "queue" || t.state === "run" || t.state === "check";
  const built = !!t.branch && ["check", "draft", "pr", "done"].includes(t.state);
  const proof = t.checks || t.problems ? proofOf(t, branch?.preview) : [];
  const learn = [...new Set(issues.concat(t.issues.map((key) => ({ key }) as Issue)).filter((i) => t.issues.some((k) => stemOf(k) === stemOf(i.key)) && isIssueKey(i.key)).flatMap((i) => explain(i).learn ?? []))];

  return (
    <>
      <TopBar crumbs={crumbs} detail={labelOf(t)}>
        <Button variant="ghost" onPress={onBack}>
          Back
        </Button>
        {active && (
          <Button isDisabled={busy} onPress={() => run("tasks.stop")}>
            Stop
          </Button>
        )}
        {(t.state === "failed" || t.state === "stopped") && (
          <Button variant="primary" isDisabled={busy} onPress={() => run("tasks.retry")}>
            Try again
          </Button>
        )}
        {(t.state === "draft" || (t.state === "pr" && ours)) && (
          <Button variant={t.fresh ? "primary" : "secondary"} isDisabled={busy} onPress={() => run("tasks.check")}>
            Check again
          </Button>
        )}
        {t.pr && <PrButton pr={t.pr} className="" />}
        {t.state === "pr" && ours && t.commit && !t.fresh && (
          <Button variant="primary" onPress={() => setMerging(true)}>
            Merge…
          </Button>
        )}
        {t.behind && <UpdateFolderButton variant="primary" onFail={setFailed} onDone={() => (void refresh(), onChange())} />}
      </TopBar>
      {merging && <MergeWindow task={t} onClose={() => setMerging(false)} onMerged={() => (setMerging(false), void refresh(), onChange())} />}
      <div className="flex min-h-0 max-w-260 flex-1 flex-col gap-4 overflow-y-auto">
        <Strip steps={stepsOf(t, live)} />
        {failed && <ErrorLine>{failed}</ErrorLine>}
        {t.state === "plan" && t.plan ? (
          <PlanView key={t.updated} task={t} busy={busy} onAnswer={(params) => run("tasks.plan", params)} onStop={() => run("tasks.stop")} />
        ) : (
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex min-w-0 flex-[999_1_440px] flex-col gap-4">
              {(t.state === "failed" || t.state === "draft" || t.note === TOO_LATE) && t.note && (
                <Section title={t.state === "failed" ? "Why it failed" : "Still open"} right={ours && !t.merged && <ResumeButton task={t} onFail={setFailed} className="" />}>
                  <div className="px-4.5 py-3.5 break-words select-text">{t.note}</div>
                </Section>
              )}
              {t.ask && active && (
                <Section title="Claude makes your change" note="In the same pull request">
                  <div className="px-4.5 py-3.5 break-words select-text">{t.ask}</div>
                </Section>
              )}
              {active && (
                <Section title="Now" note={t.state === "check" ? t.note : t.state === "queue" ? (t.note ?? "Waiting for Claude to start") : undefined}>
                  <div className="px-1.5 pb-2">
                    <TaskLog task={t} />
                  </div>
                </Section>
              )}
              {t.merged && <Left task={t} live={live} />}
              {built && <Changed task={t} />}
              {proof.length > 0 && (
                <Section title="How we know" note={t.fresh ? "Checked before the new commits" : "Checked by Rigora"}>
                  <ul className="m-0 flex list-none flex-col gap-2.5 px-4.5 py-3.5">
                    {proof.map((p) => (
                      <Line key={p.text} state={t.fresh && p.state === "ok" ? "off" : p.state} note={p.note}>
                        {p.text}
                      </Line>
                    ))}
                  </ul>
                </Section>
              )}
              {built && ours && !t.merged && !active && <Ask busy={busy} task={t} onFail={setFailed} onSend={(text) => run("tasks.change", { text })} />}
              {learn.map((text) => (
                <Learn key={text} text={text} />
              ))}
            </div>
            <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-4">
              <Section title="Solves" note={String(solvesOf(t, issues).length)}>
                <ul className="m-0 flex list-none flex-col gap-1.5 px-4.5 py-3">
                  {solvesOf(t, issues).map((s, i) => (
                    <li key={i} className="break-words">
                      {s}
                    </li>
                  ))}
                </ul>
              </Section>
              {!t.merged && branch?.preview && (
                <Section title="Try it">
                  <div className="flex flex-col items-start gap-2 px-4.5 py-3">
                    <span className={sub}>A copy of your site with this fix</span>
                    <Button onPress={() => openUrl(branch.preview!).catch((e) => setFailed(String(e)))}>Open preview</Button>
                  </div>
                </Section>
              )}
              {!!t.deploy?.length && (
                <Section title="Before it goes live" note="You do this">
                  <ul className="m-0 flex list-disc flex-col gap-1.5 py-3 pr-4.5 pl-8.5">
                    {t.deploy.map((d) => (
                      <li key={d} className="break-words select-text">
                        {d}
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// What will change, before anything does (decision 0103).
function PlanView({ task, busy, onAnswer, onStop }: { task: ClaudeTask; busy: boolean; onAnswer: (params: object) => void; onStop: () => void }) {
  const plan = task.plan!;
  const [picked, setPicked] = useState(() => plan.choices.map(() => 0));
  const [change, setChange] = useState<string>();
  const lines = (list: string[], none: string) =>
    list.length ? (
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {list.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    ) : (
      none
    );
  return (
    <>
      <Section title="The plan" note="Claude's words · nothing is changed yet">
        <dl className="m-0 grid grid-cols-[150px_1fr] gap-x-4 gap-y-3 px-4.5 py-4">
          <Qa q="What will change">{lines(plan.change, "–")}</Qa>
          <Qa q="What stays the same">{lines(plan.same, "Claude did not say")}</Qa>
          <Qa q="Files">
            <span className={`text-(length:--text-sm) ${mono}`}>{lines(plan.files, "Claude did not say")}</span>
          </Qa>
          <Qa q="What you must do">{lines(plan.you, "Nothing")}</Qa>
        </dl>
      </Section>
      {plan.choices.length > 0 && (
        <Section title="Your choice" note={`${plan.choices.length} ${plan.choices.length === 1 ? "question" : "questions"}`}>
          <div className="flex flex-col gap-4 px-4.5 py-4">
            {plan.choices.map((c, i) => (
              <fieldset key={i} className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 font-medium">{c.question}</legend>
                {c.options.map((o, n) => (
                  <label key={n} className="flex cursor-pointer items-start gap-2.5">
                    <input type="radio" name={`choice-${task.id}-${i}`} checked={picked[i] === n} onChange={() => setPicked(picked.map((p, k) => (k === i ? n : p)))} className="mt-0.5 size-4 shrink-0 accent-(--accent-6)" />
                    <span>
                      {o}
                      {n === 0 && <span className="text-fg-2"> · Claude's advice</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </Section>
      )}
      {change !== undefined && (
        <Section title="Change the plan" note="Claude writes a new one">
          <form onSubmit={(e) => (e.preventDefault(), onAnswer({ change }))} className="flex flex-col gap-3 px-4.5 py-3.5">
            <textarea autoFocus aria-label="What should be different?" value={change} onChange={(e) => setChange(e.target.value)} maxLength={2000} rows={3} placeholder="What should be different?" className={`${field} resize-y py-1.5`} />
            <div className="flex justify-end gap-2">
              <Button onPress={() => setChange(undefined)}>Cancel</Button>
              <Button type="submit" variant="primary" isDisabled={busy || !change.trim()}>
                Send
              </Button>
            </div>
          </form>
        </Section>
      )}
      {change === undefined && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button variant="ghost" isDisabled={busy} onPress={onStop}>
            Stop
          </Button>
          <Button isDisabled={busy} onPress={() => setChange("")}>
            Change the plan
          </Button>
          <Button variant="primary" isDisabled={busy} onPress={() => onAnswer({ build: picked })}>
            Build this
          </Button>
        </div>
      )}
    </>
  );
}

type Work = { files: GitFile[]; text: string; cut: number };
// Claude's own words and the code, next to each other and not mixed with what Rigora checked.
function Changed({ task }: { task: ClaudeTask }) {
  const [view, setView] = useState<"words" | "code">("words");
  const [work, setWork] = useState<Work | { error: string }>();
  const at = task.commit ?? task.merged ?? task.branch;
  useEffect(() => {
    let current = true;
    setWork(undefined);
    call<Work>("tasks.diff", { id: task.id }).then((w) => current && setWork(w), (e: Error) => current && setWork({ error: e.message }));
    return () => void (current = false);
  }, [task.id, at]);
  const files = work && "files" in work ? work.files : undefined;
  return (
    <Section
      title="What changed"
      note={view === "words" ? "Claude's words" : files && `${files.length} ${files.length === 1 ? "file" : "files"}`}
      right={
        <Segmented
          label="Changes"
          value={view}
          onChange={setView}
          options={[
            { id: "words", label: "In words" },
            { id: "code", label: "In code" },
          ]}
        />
      }
    >
      {view === "words" ? (
        <div className="flex flex-col gap-3 px-4.5 py-3.5">
          {task.changed?.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0 select-text">
              {task.changed.map((c) => (
                <li key={c} className="break-words">
                  {c}
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-fg-2">Claude did not write a summary. Look at the code or the pull request.</div>
          )}
          {files && files.length > 0 && (
            <ul aria-label="Files" className="m-0 list-none border-t border-line p-0 pt-2">
              {files.slice(0, 12).map((f) => (
                <li key={f.path} className={`flex gap-2 py-0.5 text-(length:--text-xs) ${mono}`}>
                  <span className="min-w-0 flex-1 truncate" title={f.path}>
                    {f.path}
                  </span>
                  {f.added < 0 ? <span className="text-fg-2">binary</span> : <><span className="text-live-fg">+{f.added}</span><span className="text-error-fg">−{f.removed}</span></>}
                </li>
              ))}
              {files.length > 12 && <li className={`pt-1 ${sub}`}>and {files.length - 12} more</li>}
            </ul>
          )}
        </div>
      ) : (
        <div className="pt-4">
          <Diff diff={work ?? "loading"} />
        </div>
      )}
    </Section>
  );
}

function Ask({ task, busy, onSend, onFail }: { task: ClaudeTask; busy: boolean; onSend: (text: string) => void; onFail: (message?: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Section title="Ask for a change" note={task.pr ? "Claude goes on in the same pull request" : "Claude goes on in the same branch"}>
      <form onSubmit={(e) => (e.preventDefault(), onSend(text))} className="flex flex-col gap-3 px-4.5 py-3.5">
        <textarea aria-label="What should change?" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={2} placeholder="What should change?" className={`${field} resize-y py-1.5`} />
        <div className="flex flex-wrap items-center gap-2">
          <span className={sub}>Rigora checks everything again after this.</span>
          <span className="ml-auto" />
          {task.state === "pr" && <ResumeButton task={task} onFail={onFail} className="" />}
          <Button type="submit" variant={task.state === "pr" ? "secondary" : "primary"} isDisabled={busy || !text.trim()}>
            Send
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Learn({ text }: { text: string }) {
  const [state, setState] = useState<"busy" | "done" | { error: string }>();
  const add = () => (setState("busy"), call("memory.remember", { text }).then(() => setState("done"), (e: Error) => setState({ error: e.message })));
  return (
    <Section
      title="Remember for next time"
      right={
        <Button isDisabled={state === "busy" || state === "done"} onPress={add}>
          {state === "done" ? "Added" : "Add to AGENTS.md"}
        </Button>
      }
    >
      <div className="px-4.5 py-3.5">
        {text}
        {typeof state === "object" && <ErrorLine className="mt-2">{state.error}</ErrorLine>}
      </div>
    </Section>
  );
}

function Left({ task, live }: { task: ClaudeTask; live?: boolean }) {
  const open = [
    ...(live ? [] : [live === false ? { text: "It is not live yet", note: "Your host still shows an older version" } : { text: "Rigora cannot see whether it is live", note: "Your host does not tell GitHub. Look at your site." }]),
    ...(task.behind ? [{ text: "Your folder does not have this fix yet", note: "Update folder only adds the new work. It never overwrites yours." }] : []),
  ];
  return (
    <Section title="What is left" note={open.length ? undefined : "Nothing"}>
      <ul className="m-0 flex list-none flex-col gap-2.5 px-4.5 py-3.5">
        {live && <Line>It is live</Line>}
        {!task.behind && <Line>Your folder has this fix</Line>}
        {open.map((o) => (
          <Line key={o.text} state="off" note={o.note}>
            {o.text}
          </Line>
        ))}
      </ul>
    </Section>
  );
}

// The last look before main changes (decision 0099). The sidecar checks everything again and merges only the commit Rigora checked.
function MergeWindow({ task, onClose, onMerged }: { task: ClaudeTask; onClose: () => void; onMerged: () => void }) {
  const [pull, setPull] = useState<PullState | { error: string }>();
  const [places, setPlaces] = useState<GitPlaces | null>();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [queued, setQueued] = useState(false);
  const read = useCallback(() => {
    setPull(undefined);
    call<PullState>("tasks.pull", { id: task.id }).then(setPull, (e: Error) => setPull({ error: e.message }));
  }, [task.id]);
  useEffect(() => {
    read();
    call<GitPlaces | null>("git.places").then(setPlaces, () => setPlaces(null));
  }, [read]);
  const p = pull && "number" in pull ? pull : undefined;
  const todo = task.deploy ?? [];
  const goesLive = !!places?.production;
  const lines: { state: "ok" | "open" | "off"; text: string }[] = p
    ? [
        ...(p.state === "OPEN" ? [] : [{ state: "open" as const, text: p.state === "MERGED" ? "It is already merged" : "The pull request is closed" }]),
        { state: p.same ? "ok" : "open", text: p.same ? "This is exactly what Rigora checked" : "There are new commits that Rigora did not check" },
        ...(p.draft ? [{ state: "open" as const, text: "It is still a draft on GitHub" }] : []),
        p.ci === "passed" ? { state: "ok", text: "All checks are green on GitHub" } : p.ci ? { state: "open", text: p.ci === "failed" ? "A check on GitHub failed" : "GitHub is still running its checks" } : { state: "off", text: "GitHub has no checks for this project" },
        p.unsure ? { state: "off", text: `GitHub is still looking for conflicts with ${p.base}` } : { state: p.conflict ? "open" : "ok", text: p.conflict ? `It conflicts with ${p.base}` : `No conflicts with ${p.base}` },
      ]
    : [];
  const ready = !!p && lines.every((l) => l.state !== "open") && todo.every((d) => done.has(d));
  const merge = async () => {
    setBusy(true);
    setFailed(undefined);
    await call<"merged" | "queued">("tasks.merge", { id: task.id }).then((r) => (r === "queued" ? setQueued(true) : onMerged()), (e: Error) => setFailed(e.message));
    setBusy(false);
  };
  return (
    <Dialog title={`Merge ${task.pr ? prLabel(task.pr) : "this"} into ${p?.base ?? "main"}?`} isOpen isBusy={busy} onClose={onClose}>
      <div className="mt-1 break-words text-fg-2">{task.title}</div>
      {!pull ? (
        <div className="mt-3">
          <PanelSkeleton rows={3} slow="Asking GitHub…" />
        </div>
      ) : "error" in pull ? (
        <ErrorLine className="mt-4">{pull.error}</ErrorLine>
      ) : (
        <ul className="m-0 mt-4 flex list-none flex-col gap-2 p-0">
          {lines.map((l) => (
            <Line key={l.text} state={l.state}>
              {l.text}
            </Line>
          ))}
        </ul>
      )}
      {todo.length > 0 && (
        <fieldset className="m-0 mt-4 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 font-medium">Before you merge</legend>
          {todo.map((d) => (
            <label key={d} className="flex cursor-pointer items-start gap-2.5">
              <input type="checkbox" checked={done.has(d)} onChange={() => setDone((s) => (s.has(d) ? new Set([...s].filter((x) => x !== d)) : new Set(s).add(d)))} className="mt-0.5 size-4 shrink-0 accent-(--accent-6)" />
              <span className="min-w-0 break-words">{d}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="mt-4 rounded-(--radius-sm) bg-surface px-3.5 py-2.5">
        <span className="font-medium">What happens next: </span>
        {places === undefined ? "…" : goesLive ? `your host puts ${places!.base} online by itself, so this goes live.` : "the change goes into your main branch. Rigora cannot see whether your host then puts it live by itself."}
      </div>
      {failed && <ErrorLine className="mt-2.5">{failed}</ErrorLine>}
      {queued && (
        <div role="status" className="mt-2.5 flex items-center gap-2">
          <Badge tone="warning">In line</Badge> GitHub merges it when it is its turn.
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {p && (
          <Button variant="ghost" className="-ml-3" onPress={() => openUrl(p.url).catch((e) => setFailed(String(e)))}>
            Open on GitHub
          </Button>
        )}
        {pull && !ready && !queued && (
          <Button variant="ghost" onPress={read}>
            Look again
          </Button>
        )}
        <Button className="ml-auto" isDisabled={busy} onPress={onClose}>
          {queued ? "Close" : "Cancel"}
        </Button>
        {!queued && (
          <Button variant="primary" isDisabled={!ready || busy || places === undefined} onPress={() => void merge()}>
            {busy ? "Merging…" : goesLive ? "Merge and put live" : "Merge"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
