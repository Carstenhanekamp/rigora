import { applyTemplate, folderOf, kindOf, renderSkill, stepOfSkill, templateOf, TEMPLATES, templateSteps, type TemplateKind } from "@rigora/mcp/skill-text";
import type { FailRule, Project, WorkflowEditData, WorkflowStep } from "@rigora/protocol";
import { Button, Dialog, PanelSkeleton, PanelState, Segmented, Switch, TopBar } from "@rigora/ui";
import { useEffect, useState } from "react";
import { call } from "./sidecar.ts";

// Unsaved edits live in App, so they survive a page switch (like the memory screen).
export type WorkflowDraft = { base: WorkflowStep[]; steps: WorkflowStep[] };
type Load = { state: "loading" } | { state: "ready"; data: WorkflowEditData } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const label = "mb-1.5 block text-(length:--text-sm) font-medium text-fg-2";
const field = "h-(--size-button) w-full min-w-0 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";
const FAIL: { id: FailRule; label: string }[] = [
  { id: "fix", label: "Fix it" },
  { id: "block", label: "Block" },
  { id: "warn", label: "Warn" },
];

function IconButton({ label: name, path, onPress, disabled }: { label: string; path: string; onPress: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={name} disabled={disabled} onClick={onPress} className="grid size-6 flex-none place-items-center rounded-(--radius-sm) text-fg-2 outline-none hover:bg-surface-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-4 disabled:opacity-30">
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </button>
  );
}
const UP = "m4.5 9.5 3.5-3.5 3.5 3.5";
const DOWN = "m4.5 6.5 3.5 3.5 3.5-3.5";
const PLUS = "M8 3.5v9M3.5 8h9";

const move = <T,>(list: T[], i: number, d: number) => {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};
// A step is changed when its fields differ from what was read; a new step has no source.
const changedOf = (d: WorkflowDraft) => d.steps.filter((s) => s.source === undefined || JSON.stringify(s) !== JSON.stringify(d.base.find((b) => b.folder === s.folder))).map((s) => s.folder);
const isDirty = (d: WorkflowDraft) => changedOf(d).length > 0 || d.steps.map((s) => s.folder).join() !== d.base.map((s) => s.folder).join();

// Board WerkwijzeBewerken (4.3): steps left, the selected step in the middle, its SKILL.md on the right.
export function WorkflowEditPage({ project, draft, setDraft, onDone }: { project: Project; draft?: WorkflowDraft; setDraft: (d: WorkflowDraft | undefined) => void; onDone: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [ask, setAsk] = useState<TemplateKind>(); // a template that would replace checks the user changed

  const fetch = () =>
    call<WorkflowEditData | null>("workflow.steps").then(
      (data) => setLoad(data ? { state: "ready", data } : { state: "error", message: "No project open." }),
      (e) => setLoad({ state: "error", message: (e as Error).message }),
    );
  useEffect(() => void fetch(), []);

  const data = load.state === "ready" ? load.data : undefined;
  const d: WorkflowDraft | undefined = draft ?? (data && { base: data.steps, steps: data.steps });
  const dirty = !!d && isDirty(d);
  const edit = (steps: WorkflowStep[]) => d && (setDraft({ base: d.base, steps }), setSaved(false), setFailed(undefined));
  const cur = d?.steps[Math.min(sel, d.steps.length - 1)];
  const at = d && cur ? d.steps.indexOf(cur) : 0;
  const set = (change: Partial<WorkflowStep>) => d && cur && edit(d.steps.map((s, i) => (i === at ? { ...s, ...change } : s)));

  const save = async () => {
    if (!d) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const fresh = await call<WorkflowEditData>("workflow.save", { steps: d.steps, changed: changedOf(d) });
      setLoad({ state: "ready", data: fresh });
      setDraft(undefined);
      setSaved(true);
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const catalog = data?.catalog ?? [];
  const template = () => (setDraft({ base: d?.base ?? [], steps: [...templateSteps(catalog, kindOf(project)), ...(d?.steps ?? [])] }), setSel(0)); // skills that are no steps stay, after them
  // Sjabloon (plan 0045): only the editor state changes; Opslaan writes, Herstellen undoes.
  const hasSteps = !!d?.steps.some((s) => Object.hasOwn(stepOfSkill, s.folder.toLowerCase()));
  const active = d && templateOf(d.steps, catalog, kindOf(project));
  const apply = (kind: TemplateKind) => d && (edit(applyTemplate(d.steps, templateSteps(catalog, kind))), setAsk(undefined));
  const addStep = () => {
    if (!d) return;
    const taken = new Set(d.steps.map((s) => s.folder));
    let n = 1;
    while (taken.has(n === 1 ? "new-step" : `new-step-${n}`)) n++;
    const folder = n === 1 ? "new-step" : `new-step-${n}`;
    edit([...d.steps, { folder, name: "New step", when: "", on: true, rules: [""], checks: [], approve: false, keep: { meta: [], checks: [], extra: "" } }]);
    setSel(d.steps.length);
  };

  const status = failed ?? (dirty ? "Not saved" : saved ? "Saved · not committed yet" : "In sync");

  return (
    <>
      <TopBar crumbs={[project.name, "Workflows", "Edit"]}>
        <div className="flex items-center gap-2">
          <Button onPress={onDone}>Done</Button>
          {dirty && (
            <>
              <Button isDisabled={busy} onPress={() => (setDraft(undefined), setFailed(undefined))}>
                Revert
              </Button>
              <Button variant="primary" isDisabled={busy} onPress={save}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </>
          )}
        </div>
      </TopBar>
      <div className="flex flex-1 flex-wrap items-start gap-3 px-5 pt-4 pb-6">
        {load.state === "loading" ? (
          <div className={`${card} flex-1`}>
            <PanelSkeleton />
          </div>
        ) : load.state === "error" ? (
          <div className={`${card} flex flex-1`}>
            <PanelState title="Could not read the workflow" text={load.message} error>
              <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Try again</Button>
            </PanelState>
          </div>
        ) : !d || !cur ? (
          <div className={`${card} flex flex-1`}>
            <PanelState title="No workflow yet" text="The steps become skills in .claude/skills, with the same rules in AGENTS.md for Codex.">
              <Button onPress={template}>Start with the default workflow</Button>
              {failed && <p className="m-0 mt-2 text-(length:--text-sm) text-error-fg">{failed}</p>}
            </PanelState>
          </div>
        ) : (
          <>
            <nav aria-label="Steps" className="flex min-w-[200px] flex-[0_1_236px] flex-col gap-0.5">
              <div className="px-2.5 pt-0.5 pb-1.5 text-(length:--text-sm) font-medium text-fg-2">Steps</div>
              {d.steps.map((s, i) => (
                <div key={s.folder} className={`flex items-center gap-0.5 rounded-(--radius-sm) py-1.5 pr-1 pl-2.5 ${i === at ? "bg-surface-hover" : "hover:bg-surface"}`}>
                  <button type="button" onClick={() => setSel(i)} aria-current={i === at ? "true" : undefined} className="min-w-0 flex-1 rounded-(--radius-sm) text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                    <span className={`block font-medium ${s.on ? "" : "text-fg-3 line-through"}`}>{s.name || "Untitled"}</span>
                    <span className={`block text-(length:--text-xs) text-fg-3 ${mono}`}>.claude/skills/{s.folder}</span>
                  </button>
                  <IconButton label={`Move ${s.name} up`} path={UP} disabled={i === 0} onPress={() => (edit(move(d.steps, i, -1)), setSel(i === at ? i - 1 : i - 1 === at ? i : at))} />
                  <IconButton label={`Move ${s.name} down`} path={DOWN} disabled={i === d.steps.length - 1} onPress={() => (edit(move(d.steps, i, 1)), setSel(i === at ? i + 1 : i + 1 === at ? i : at))} />
                </div>
              ))}
              {!hasSteps && (
                <Button className="mt-1.5 self-start" onPress={template}>
                  Add the default steps
                </Button>
              )}
              <Button variant="ghost" className="mt-1.5 self-start" onPress={addStep}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d={PLUS} />
                </svg>
                Add step
              </Button>
              <label className="mt-4 px-2.5">
                <span className={label}>Template</span>
                <select value={active ?? ""} disabled={!hasSteps} onChange={(e) => (active ? apply(e.target.value as TemplateKind) : setAsk(e.target.value as TemplateKind))} className={field}>
                  {!active && <option value="">Custom checks</option>}
                  {TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </nav>

            <section aria-label="Edit step" className={`${card} min-w-0 flex-[999_1_420px]`}>
              <div className="flex items-center gap-2.5 border-b border-line px-4 py-2.5">
                <span className={`min-w-0 text-(length:--text-xs) text-fg-2 [overflow-wrap:anywhere] ${mono}`}>.claude/skills/{cur.folder}/SKILL.md</span>
                <span className="ml-auto text-(length:--text-sm) text-fg-2">Active</span>
                <Switch label="Step active" isSelected={cur.on} onChange={(on) => set({ on })} />
              </div>
              <div className="flex flex-col gap-4.5 p-4">
                <div className="flex flex-wrap gap-3">
                  <label className="flex-[1_1_160px]">
                    <span className={label}>Name</span>
                    <input value={cur.name} onChange={(e) => set({ name: e.target.value, ...(cur.source === undefined ? { folder: folderOf(e.target.value) } : {}) })} className={field} />
                  </label>
                  <label className="flex-[3_1_280px]">
                    <span className={label}>When</span>
                    <input value={cur.when} onChange={(e) => set({ when: e.target.value })} className={field} />
                  </label>
                </div>

                <div>
                  <span className={label}>What Claude does</span>
                  <div className="flex flex-col gap-1.5">
                    {cur.rules.map((r, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <span className="w-4.5 flex-none text-right text-(length:--text-sm) text-fg-3 tabular-nums">{i + 1}</span>
                        <label className="min-w-0 flex-1">
                          <span className="sr-only">Rule {i + 1}</span>
                          <input value={r} onChange={(e) => set({ rules: cur.rules.map((x, j) => (j === i ? e.target.value : x)) })} className={field} />
                        </label>
                        <IconButton label={`Move rule ${i + 1} up`} path={UP} disabled={i === 0} onPress={() => set({ rules: move(cur.rules, i, -1) })} />
                        <IconButton label={`Move rule ${i + 1} down`} path={DOWN} disabled={i === cur.rules.length - 1} onPress={() => set({ rules: move(cur.rules, i, 1) })} />
                        <IconButton label={`Delete rule ${i + 1}`} path="m4.5 4.5 7 7M11.5 4.5l-7 7" onPress={() => set({ rules: cur.rules.filter((_, j) => j !== i) })} />
                      </div>
                    ))}
                  </div>
                  <Button variant="ghost" className="mt-1.5" onPress={() => set({ rules: [...cur.rules, ""] })}>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                      <path d={PLUS} />
                    </svg>
                    Add rule
                  </Button>
                </div>

                <div>
                  <span className={label}>Checks</span>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-4 gap-y-0.5">
                    {catalog.map((c) => (
                      <div key={c.id} className="flex min-h-8.5 items-center gap-2.5">
                        <Switch label={c.label} isSelected={cur.checks.includes(c.id)} onChange={(on) => set({ checks: on ? [...cur.checks, c.id] : cur.checks.filter((x) => x !== c.id) })} />
                        <span className="min-w-0">
                          <span className="block">{c.label}</span>
                          <span className={`block text-(length:--text-xs) text-fg-3 ${c.id === "review" ? "" : mono}`}>{c.command}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-(length:--text-sm) font-medium text-fg-2">When a check fails</span>
                  <Segmented label="When a check fails" options={FAIL} value={(cur.fail ?? "") as FailRule} onChange={(fail) => set({ fail, tries: fail === "fix" ? (cur.tries ?? 2) : undefined })} />
                </div>
                {cur.fail === "fix" && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <span className="text-(length:--text-sm) font-medium text-fg-2">Maximum tries</span>
                    <Segmented label="Maximum tries" options={["1", "2", "3"].map((n) => ({ id: n, label: `${n}x` }))} value={String(cur.tries ?? 2)} onChange={(n) => set({ tries: Number(n) })} />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2.5 border-t border-line pt-2.5">
                  <span className="font-medium">Needs approval</span>
                  <Switch label="Needs approval" isSelected={cur.approve} onChange={(approve) => set({ approve })} />
                </div>
              </div>
            </section>

            <aside aria-label="File preview" className={`${card} flex max-w-[360px] min-w-0 flex-[1_1_300px] flex-col overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                <span className="font-semibold">SKILL.md</span>
                <span role={failed ? "alert" : undefined} className={`text-(length:--text-sm) ${failed ? "text-error-fg" : dirty ? "text-warning-fg" : "text-live-fg"}`}>
                  {status}
                </span>
              </div>
              <pre className={`m-0 flex-1 bg-surface px-4 py-3.5 text-(length:--text-xs) leading-relaxed whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere] ${mono}`}>
                {renderSkill(cur, catalog)}
              </pre>
              <div className="border-t border-line px-4 py-2.5 text-(length:--text-sm) text-fg-2">Also in AGENTS.md for Codex</div>
            </aside>
          </>
        )}
      </div>
      <Dialog title="Replace checks?" isOpen={ask !== undefined} onClose={() => setAsk(undefined)}>
        <p className="mt-2 mb-0 text-fg-2">Your steps have custom checks. {TEMPLATES.find((t) => t.id === ask)?.label} replaces the checks from Design to Ship; rules and other fields stay. Revert undoes it as long as you have not saved.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onPress={() => setAsk(undefined)}>Cancel</Button>
          <Button variant="primary" onPress={() => ask && apply(ask)}>
            Replace
          </Button>
        </div>
      </Dialog>
    </>
  );
}
