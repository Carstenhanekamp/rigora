import type { GitOverview, Memory, MemoryItem, Project } from "@rigora/protocol";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { useEffect, useState, type ReactNode } from "react";
import type { GitLoad } from "./Git.tsx";
import { call } from "./sidecar.ts";

export type MemoryLoad = { state: "loading" } | { state: "ready"; memory: Memory } | { state: "error"; message: string };
// An unsaved edit and the text it started from, so a save never overwrites a newer file. Kept in App, per project and item.
export type Drafts = Record<string, { text: string; base: string }>;

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const STEPS = [
  ["design", "Design"],
  ["build", "Build"],
  ["check", "Check"],
  ["test", "Test"],
  ["ship", "Ship"],
] as const;
const stepIndex = (step?: string) => STEPS.findIndex(([id]) => id === step);
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const done = (i: MemoryItem) => i.status === "done";
// New files get [TO FILL IN]; older ones still hold the Dutch [NOG INVULLEN].
const UNFILLED = new Set(["[TO FILL IN]", "[NOG INVULLEN]"]);
type Mode = "read" | "split" | "edit";

// Geheugen board: AGENTS.md, decisions and the inbox; or the plans. The document opens on the right.
export function MemoryPage({
  project,
  load,
  git,
  drafts: allDrafts,
  setDrafts: setAllDrafts,
  focus,
  onRetry,
  onChange,
}: {
  project: Project;
  load: MemoryLoad;
  git: GitLoad;
  drafts: Drafts;
  setDrafts: (change: (d: Drafts) => Drafts) => void;
  focus?: string; // a decision to open, side by side, to fill in
  onRetry: () => void;
  onChange: (m: Memory) => void;
}) {
  const [tab, setTab] = useState<"memory" | "plans">("memory");
  const [selected, setSelected] = useState<Record<string, string>>(focus ? { memory: focus } : {});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Mode>(focus ? "split" : "read");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [note, setNote] = useState<string>();
  const [unfilled, setUnfilled] = useState<string[]>([]);

  const memory = load.state === "ready" ? load.memory : undefined;
  const items = memory?.items ?? [];
  const groups: [string, MemoryItem[]][] =
    tab === "memory"
      ? [
          ["Always loaded", items.filter((i) => i.kind === "agents")],
          ["Decisions", items.filter((i) => i.kind === "decision")],
          ["Inbox", items.filter((i) => i.kind === "inbox")],
        ]
      : [
          ["In progress", items.filter((i) => i.kind === "plan" && !done(i))],
          ["Finished", items.filter((i) => i.kind === "plan" && done(i))],
        ];
  const shown = groups.flatMap(([, list]) => list);
  const current = shown.find((i) => i.id === selected[tab]) ?? shown[0];
  const key = (id: string) => `${project.path}\0${id}`;
  const text = current && texts[current.id];
  const edit = current && allDrafts[key(current.id)];
  const dirty = edit !== undefined && edit.text !== edit.base;
  const draft = dirty ? edit.text : text; // an edit typed and undone shows the file as it is on disk
  const setDraft = (id: string, value: string | undefined) =>
    setAllDrafts(({ [key(id)]: old, ...rest }) => {
      const base = old?.base ?? texts[id] ?? value;
      return value === undefined || value === base ? rest : { ...rest, [key(id)]: { text: value!, base: base! } }; // back to the start: no edit
    });

  // The list is read again after every index update; the open file's text then too, so the reader shows what is on disk.
  useEffect(() => setTexts({}), [load]);
  useEffect(() => setFailed(undefined), [current?.id]);
  useEffect(() => {
    if (!current || texts[current.id] !== undefined) return;
    call<string>("memory.read", { id: current.id }).then(
      (t) => setTexts((all) => ({ ...all, [current.id]: t })),
      (e) => setFailed((e as Error).message),
    );
  }, [current?.id, texts]);

  // Decisions with a placeholder get a chip in the list; their text is read after every index update.
  useEffect(() => {
    let live = true;
    const decisions = items.filter((i) => i.kind === "decision");
    Promise.all(decisions.map((i) => call<string>("memory.read", { id: i.id }).then((t) => [...UNFILLED].some((u) => t.includes(u)), () => false))).then((hits) => live && setUnfilled(decisions.filter((_, n) => hits[n]).map((i) => i.id)));
    return () => void (live = false);
  }, [memory]);

  // Every change answers with the new list; the file's text is read again.
  const act = async (method: string, params: object, after?: () => void) => {
    setBusy(true);
    setFailed(undefined);
    setNote(undefined);
    await call<Memory>(method, params)
      .then((m) => {
        setTexts({});
        after?.();
        onChange(m);
      }, (e) => setFailed((e as Error).message))
      .finally(() => setBusy(false));
  };
  // Typing during the save stays: the draft goes only when it still equals what was saved.
  const save = () => {
    if (!current || !edit || busy) return;
    const saved = edit.text;
    act("memory.save", { id: current.id, text: saved, base: edit.base }, () => (
      setNote(`Saved · commit on ${current.branch ?? head ?? "your current branch"}`),
      setAllDrafts(({ [key(current.id)]: now, ...rest }) => (!now || now.text === saved ? rest : { ...rest, [key(current.id)]: { text: now.text, base: saved } }))
    ));
  };
  const plans = items.filter((i) => i.kind === "plan" && !done(i)).length;
  const branch = current?.branch && git.state === "ready" ? git.git?.branches.find((b) => b.name === current.branch) : undefined;
  const head = git.state === "ready" ? git.git?.branches.find((b) => b.current)?.name : undefined;
  // A new file opens in the editor; it is written, not committed (decision 0013).
  const create = async (title: string, kind: "decision" | "plan") => {
    const made = await call<{ id: string; memory: Memory }>("memory.new", { kind, title });
    const to = kind === "plan" ? "plans" : "memory";
    onChange(made.memory);
    setTab(to);
    setSelected((s) => ({ ...s, [to]: made.id }));
    setMode("edit");
    setNote(undefined);
  };

  return (
    <>
      <TopBar crumbs={[project.name, "Memory"]}>
        {memory && (
          <Segmented
            label="View"
            value={tab}
            onChange={(t) => (setTab(t), setNote(undefined))}
            options={[
              { id: "memory", label: `Memory ${items.filter((i) => i.kind !== "plan").length}` },
              { id: "plans", label: `Plans ${plans}` },
            ]}
          />
        )}
        {memory && <Button onPress={() => setAdding(true)}>New</Button>}
      </TopBar>
      {adding && <NewDialog title="New" kind={tab === "plans" ? "plan" : "decision"} submit="Create" onSubmit={create} onClose={() => setAdding(false)} />}
      {load.state === "loading" ? (
        <Panel title="Memory">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !memory ? (
        <Panel title="Memory">
          <PanelState error title="Could not read the memory" text={load.state === "error" ? load.message : ""}>
            <Button onPress={onRetry}>Try again</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <nav aria-label={tab === "memory" ? "Memory" : "Plans"} className={`${card} w-[280px] shrink-0 overflow-y-auto p-1.5`}>
            {groups.map(([title, list], g) => (
              <div key={title}>
                <div className={`flex items-baseline justify-between px-2.5 pb-1 text-(length:--text-sm) font-medium text-fg-2 ${g ? "pt-3.5" : "pt-1"}`}>
                  <span>{title}</span>
                  {title === "Always loaded" && <span className={`font-normal tabular-nums ${memory.budget > memory.advised ? "text-error-fg" : ""}`}>{kb(memory.budget)}</span>}
                </div>
                {title === "Always loaded" && (
                  <div aria-hidden="true" className="mx-2.5 mt-0.5 mb-1 h-[3px] rounded-full bg-surface-hover">
                    <div className={`h-[3px] rounded-full ${memory.budget > memory.advised ? "bg-error-fg" : "bg-fg-3"}`} style={{ width: `${Math.max(3, Math.min(100, (memory.budget / memory.advised) * 100))}%` }} />
                  </div>
                )}
                {list.map((i) => (
                  <ItemButton key={i.id} item={i} selected={i.id === current?.id} failing={i.branch !== undefined && git.state === "ready" && git.git?.branches.find((b) => b.name === i.branch)?.ci === "failed"} unfilled={unfilled.includes(i.id)} onSelect={() => (setSelected((s) => ({ ...s, [tab]: i.id })), setNote(undefined))} />
                ))}
                {title === "Inbox" && list.length === 0 && <div className="px-2.5 pt-1 pb-2.5 text-(length:--text-sm) text-fg-2">No new notes. What Claude Code remembers locally about this project comes in here, so you can share it with the team.</div>}
              </div>
            ))}
            {tab === "plans" && plans === 0 && items.every((i) => i.kind !== "plan") && <div className="px-2.5 py-2 text-(length:--text-sm) text-fg-2">No plans yet. A plan lives in .rigora/plans and starts at Design.</div>}
          </nav>

          <section aria-label="Document" className={`${card} flex min-w-0 flex-1 flex-col overflow-hidden`}>
            {!current ? (
              <PanelState title={tab === "memory" ? "No memory yet" : "No plans yet"} text={tab === "memory" ? "Put rules in AGENTS.md and decisions in .rigora/memory." : "Plans live in .rigora/plans."} />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-3.5 py-2">
                  <span className={`min-w-0 truncate text-(length:--text-xs) text-fg-2 ${mono}`}>{current.path}</span>
                  {dirty && <span role="img" aria-label="Not saved" className="size-[7px] rounded-full bg-warning-fg" />}
                  {note && !dirty && <span role="status" className="shrink-0 text-(length:--text-xs) text-live-fg">{note}</span>}
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {current.kind === "inbox" ? (
                      <>
                        <Button isDisabled={busy} onPress={() => act("memory.inbox", { id: current.id, action: "dismiss" })}>
                          Ignore
                        </Button>
                        <Button variant="primary" isDisabled={busy} onPress={() => act("memory.inbox", { id: current.id, action: "agents" }, () => (setSelected((s) => ({ ...s, [tab]: "AGENTS.md" })), setNote("Added to AGENTS.md")))}>
                          Add to AGENTS.md
                        </Button>
                      </>
                    ) : (
                      <>
                        {(current.kind === "decision" || current.kind === "plan") && !dirty && (
                          <Segmented label="Load" value={current.load} onChange={(l) => act("memory.load", { id: current.id, load: l })} options={[{ id: "always", label: "Always" }, { id: "request", label: "On request" }]} />
                        )}
                        <Segmented label="Mode" value={mode} onChange={setMode} options={[{ id: "read", label: "Read" }, { id: "split", label: "Side by side" }, { id: "edit", label: "Edit" }]} />
                        {dirty && (
                          <>
                            <Button onPress={() => (setDraft(current.id, undefined), setFailed(undefined), setTexts(({ [current.id]: _, ...rest }) => rest))}>Revert</Button>
                            <Button variant="primary" isDisabled={busy} onPress={save}>
                              Save
                            </Button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {failed && (
                  <div role="alert" className="border-b border-line px-3.5 py-2 text-(length:--text-sm) text-error-fg">
                    {failed}
                  </div>
                )}
                {current.kind === "plan" && (
                  <div className="flex flex-wrap items-center gap-3.5 border-b border-line bg-surface px-3.5 py-2.5">
                    <ol aria-label="Step" className="m-0 flex list-none items-center gap-1 p-0">
                      {STEPS.map(([id, label], n) => {
                        const at = stepIndex(current.step);
                        const state = done(current) || n < at ? "done" : n === at ? "now" : "next";
                        return (
                          <li key={id} aria-current={state === "now" ? "step" : undefined} className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-(length:--text-sm) ${state === "now" ? "bg-bg font-medium shadow-[0_0_0_1px_var(--line)]" : state === "done" ? "text-fg" : "text-fg-3"}`}>
                            <span aria-hidden="true" className={`size-1.5 rounded-full ${state === "next" ? "bg-line" : state === "done" ? "bg-live-fg" : branch?.ci === "failed" ? "bg-error-fg" : "bg-fg"}`} />
                            {label}
                          </li>
                        );
                      })}
                    </ol>
                    <div className="ml-auto flex flex-wrap items-center gap-3.5 text-(length:--text-sm)">
                      {current.branch && <span className={mono}>{current.branch}</span>}
                      {branch?.pr && <span className={`text-fg-2 ${mono}`}>PR #{branch.pr.number}</span>}
                      {branch?.ci && <Badge tone={branch.ci === "failed" ? "error" : branch.ci === "passed" ? "live" : "neutral"}>{branch.ci === "failed" ? "CI failed" : branch.ci === "passed" ? "Checks green" : "CI running"}</Badge>}
                    </div>
                  </div>
                )}
                <div className="flex min-h-0 flex-1">
                  {draft === undefined && failed ? (
                    <PanelState error title="Could not read this file" text={failed} />
                  ) : draft === undefined ? (
                    <div className="flex-1 p-6">
                      <PanelSkeleton />
                    </div>
                  ) : (
                    <>
                      {mode !== "read" && current.kind !== "inbox" && (
                        <label className={`flex min-w-0 flex-1 ${mode === "split" ? "border-r border-line" : ""}`}>
                          <span className="sr-only">Markdown of {current.title}</span>
                          <textarea
                            value={draft}
                            onChange={(e) => setDraft(current.id, e.target.value)}
                            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "s" && (e.preventDefault(), dirty && save())}
                            spellCheck={false}
                            className={`block w-full flex-1 resize-none border-0 bg-transparent px-8 py-6 text-(length:--text-ui) leading-relaxed outline-none ${mono}`}
                          />
                        </label>
                      )}
                      {(mode !== "edit" || current.kind === "inbox") && (
                        <article className="min-w-0 flex-1 overflow-y-auto px-10 py-8">
                          <Markdown text={draft} />
                        </article>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}

const field = "h-(--size-input) w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";

// Title of a new decision or plan; Werkwijzen uses it for Nieuwe feature (no kind, a detail line instead).
export function NewDialog({ title, kind: start, detail, submit, onSubmit, onClose }: { title: string; kind?: "decision" | "plan"; detail?: (name: string) => ReactNode; submit: string; onSubmit: (name: string, kind: "decision" | "plan") => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState(start ?? "plan");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit(name.trim(), kind);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} isOpen isBusy={busy} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), void send())} className="mt-4">
        {start && (
          <div className="mb-3">
            <Segmented label="Type" value={kind} onChange={setKind} options={[{ id: "decision", label: "Decision" }, { id: "plan", label: "Plan" }]} />
          </div>
        )}
        <label className="block">
          <span className="mb-1 block text-(length:--text-sm) font-medium text-fg-2">{start ? "Title" : "Name"}</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        {detail && name.trim() && <div className="mt-2 text-(length:--text-sm) text-fg-2">{detail(name)}</div>}
        {error && (
          <div role="alert" className="mt-2.5 text-(length:--text-sm) text-error-fg">
            {error}
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button onPress={onClose} isDisabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !name.trim()}>
            {submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ItemButton({ item: i, selected, failing, unfilled, onSelect }: { item: MemoryItem; selected: boolean; failing: boolean; unfilled: boolean; onSelect: () => void }) {
  const at = stepIndex(i.step);
  const chip = i.kind === "plan" ? (done(i) ? <Badge tone="live">done</Badge> : at >= 0 ? <Badge tone={failing ? "error" : "neutral"}>{STEPS[at][1]}</Badge> : null) : unfilled ? <Badge tone="warning">reason missing</Badge> : i.kind === "decision" && i.load === "always" ? <Badge>always</Badge> : null;
  const sub = i.kind === "plan" ? (i.branch ?? i.path) : i.kind === "inbox" ? "Claude Code · local" : i.path;
  return (
    <button type="button" aria-current={selected ? "true" : undefined} onClick={onSelect} className={`mt-0.5 block w-full rounded-(--radius-sm) px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${selected ? "bg-surface-hover" : "hover:bg-surface"}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-medium">{i.title}</span>
        {chip}
      </span>
      <span className={`mt-0.5 block truncate text-(length:--text-xs) text-fg-2 ${mono}`}>{sub}</span>
      {i.kind === "plan" && !done(i) && at >= 0 && (
        <span aria-hidden="true" className="mt-2 block h-1 rounded-full bg-surface-hover">
          <span className={`block h-1 rounded-full ${failing ? "bg-error-fg" : "bg-fg"}`} style={{ width: `${((at + 1) / STEPS.length) * 100}%` }} />
        </span>
      )}
    </button>
  );
}

// **bold**, `code` and the [TO FILL IN] placeholder inside a line.
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[TO FILL IN\]|\[NOG INVULLEN\])/).map((part, i) =>
    UNFILLED.has(part) ? (
      <span key={i} className="text-warning-fg">
        {part}
      </span>
    ) : part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i} className={`rounded-[4px] bg-surface px-1 text-[0.9em] ${mono}`}>
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

// Enough Markdown for decisions and plans: headings, lists, checkboxes, code blocks, paragraphs. Frontmatter is left out.
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let para: string[] = [];
  let code: string[] | undefined;
  const flush = () => para.length && (out.push(<p key={out.length} className="m-0 mb-2.5 leading-relaxed text-fg">{inline(para.join(" "))}</p>), (para = []));
  for (const line of text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").split("\n")) {
    const l = line.trim();
    if (l.startsWith("```")) {
      if (code) (out.push(<pre key={out.length} className={`m-0 mb-3 overflow-x-auto rounded-(--radius-sm) bg-surface p-3 text-(length:--text-sm) ${mono}`}>{code.join("\n")}</pre>), (code = undefined));
      else (flush(), (code = []));
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    const check = /^- \[( |x)\]\s+(.*)$/i.exec(l);
    const numbered = /^(\d+)\.\s+(.*)$/.exec(l);
    if (!l) flush();
    else if (h) (flush(), out.push(h[1].length === 1 ? <h1 key={out.length} className="m-0 mb-4 text-2xl font-semibold tracking-tight">{inline(h[2])}</h1> : <h2 key={out.length} className="m-0 mt-6 mb-2 text-(length:--text-md) font-semibold">{inline(h[2])}</h2>));
    else if (check)
      (flush(),
        out.push(
          <div key={out.length} className="flex items-start gap-2.5 py-0.5">
            <span role="img" aria-label={check[1] === " " ? "Open" : "Done"} className={`mt-1 grid size-3.5 shrink-0 place-items-center rounded-[4px] ${check[1] === " " ? "border-[1.5px] border-line" : "bg-fg"}`}>
              {check[1] !== " " && (
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="var(--bg)" strokeWidth="2.4">
                  <path d="m3.5 8.5 3 3 6-7" />
                </svg>
              )}
            </span>
            <span className={check[1] === " " ? "" : "text-fg-2 line-through decoration-line"}>{inline(check[2])}</span>
          </div>,
        ));
    else if (numbered)
      (flush(),
        out.push(
          <div key={out.length} className="flex items-start gap-2.5 py-0.5">
            <span className="w-4 shrink-0 text-right text-fg-2 tabular-nums">{numbered[1]}.</span>
            <span>{inline(numbered[2])}</span>
          </div>,
        ));
    else if (/^[-*]\s/.test(l))
      (flush(),
        out.push(
          <div key={out.length} className="flex items-start gap-2.5 py-0.5">
            <span aria-hidden="true" className="mt-2 size-[5px] shrink-0 rounded-full bg-fg-3" />
            <span>{inline(l.slice(2))}</span>
          </div>,
        ));
    else para.push(l);
  }
  flush();
  if (code) out.push(<pre key={out.length} className={`m-0 mb-3 rounded-(--radius-sm) bg-surface p-3 text-(length:--text-sm) ${mono}`}>{code.join("\n")}</pre>);
  return <>{out}</>;
}
