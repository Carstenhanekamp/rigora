import type { CheckItem, Feature, Project, StepId, WorkflowOverview } from "@rigora/protocol";
import { Badge, Button, Dialog, ErrorLine, Panel, PanelSkeleton, PanelState, TopBar } from "@rigora/ui";
import { slugOf } from "@rigora/core/slug";
import { stepOfSkill } from "@rigora/mcp/skill-text";
import { isFeature, promptData } from "@rigora/mcp/task-prompt";
import { useContext, useEffect, useState } from "react";
import { stepsOf, Strip } from "./Fix.tsx";
import { field } from "./parts.tsx";
import { useBusy } from "./running.ts";
import { call } from "./sidecar.ts";
import { labelOf, nextOf, OpenTask, useTasks } from "./Tasks.tsx";

type Load = { state: "loading" } | { state: "ready"; data: WorkflowOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const stepLabel: Record<StepId, string> = { design: "Design", build: "Build", check: "Check", test: "Test", ship: "Ship" };
const agentsLabel = { synced: "In sync", outdated: "Outdated", missing: "Missing" } as const;
const ciLabel = { synced: "In sync", differs: "Differs", missing: "Missing", foreign: "Not from Rigora" } as const;

function CheckMark({ state }: { state: CheckItem["state"] }) {
  const label = { ok: "passed", error: "failed", running: "running", none: "not run" }[state];
  return (
    <span className="mt-0.5 flex-none">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="1.6" className={state === "ok" ? "stroke-live-fg" : state === "error" ? "stroke-error-fg" : "stroke-fg-3"}>
        {state === "ok" ? <path d="m3.5 8.5 3 3 6-7" /> : state === "error" ? <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" /> : <circle cx="8" cy="8" r="3" />}
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const promptFor = (project: string, f: Feature) =>
  [
    `These checks fail on ${f.branch ?? f.title} in ${project} (step ${stepLabel[f.step]} of ${f.plan}):`,
    ...f.checks.filter((c) => c.state === "error").map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ""}${c.output ? `:\n${c.output}` : ""}`),
    "Fix them following the workflow, then say what you changed.",
  ].join("\n");

// The user's own words are the instruction, so they are not in quotes.
export const featurePrompt = (project: string, title: string, what: string) =>
  [
    `Build something new in ${promptData(project, 80)}: ${title}`,
    "What the user wants:",
    what,
    "Follow the workflow of this project (AGENTS.md and .claude/skills) when it has one. Use the components and patterns that are already there before you make new ones, and build only what is asked. Add tests when the project has tests.",
  ].join("\n\n");

// A new feature goes to Claude as a task that starts with a plan (decision 0105). Or the user starts with an empty plan and a branch.
function FeatureDialog({ onSend, onOwn, onClose }: { onSend: (title: string, what: string) => Promise<void>; onOwn: (title: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [what, setWhat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const go = async (work: Promise<void>) => {
    setBusy(true);
    setError(undefined);
    await work.then(onClose, (e: Error) => (setError(e.message), setBusy(false)));
  };
  return (
    <Dialog title="New feature" isOpen isBusy={busy} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), void go(onSend(title.trim(), what.trim())))} className="mt-4 flex flex-col gap-3">
        <label className="block">
          <span className="mb-1 block text-(length:--text-sm) font-medium text-fg-2">Name</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Newsletter sign-up" className={`${field} h-(--size-input)`} />
        </label>
        <label className="block">
          <span className="mb-1 block text-(length:--text-sm) font-medium text-fg-2">What should it do?</span>
          <textarea value={what} onChange={(e) => setWhat(e.target.value)} maxLength={4000} rows={5} placeholder="A form at the bottom of every page. The address is saved in the CMS and the visitor gets a thank-you message." className={`${field} resize-y py-1.5`} />
        </label>
        {error && <ErrorLine>{error}</ErrorLine>}
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {slugOf(title) && (
            <Button variant="ghost" className="-ml-3" isDisabled={busy} onPress={() => void go(onOwn(title.trim()))}>
              Only make branch and plan
            </Button>
          )}
          <Button className="ml-auto" isDisabled={busy} onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !title.trim() || !what.trim()}>
            {busy ? "Sending…" : "Ask Claude for a plan"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// Board Werkwijzen (4.3): running features, the step each is in, and the checklist of that step.
// `requested`: Archief › Nieuwe feature in the menu bar (plan 0040). Called once the overview is there.
export function WorkflowsPage({ project, onEdit, onChange, requested }: { project: Project; onEdit: () => void; onChange: () => void; requested?: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [selected, setSelected] = useState<string>();
  const [own, setBusy] = useState<"run" | "sync">();
  const [runningPlan, setRunningPlan] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [adding, setAdding] = useState(false);
  const [ciOpen, setCiOpen] = useState(false);
  const [ciBusy, setCiBusy] = useState(false);
  const [ciError, setCiError] = useState<string>();

  const fetch = () =>
    call<WorkflowOverview | null>("workflow.get").then(
      (data) => setLoad(data ? { state: "ready", data } : { state: "error", message: "No project open." }),
      (e) => setLoad({ state: "error", message: (e as Error).message }),
    );
  useEffect(() => void fetch(), []);
  const checking = useBusy("workflow.run", (error) => void (own || (setFailed(error), fetch()))); // checks from before the user came to this page
  const busy = own ?? (checking ? "run" : undefined);
  const act = async (kind: "run" | "sync", method: string, params?: { plan: string }) => {
    setBusy(kind);
    setRunningPlan(params?.plan);
    setFailed(undefined);
    try {
      setLoad({ state: "ready", data: await call<WorkflowOverview>(method, params) });
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(undefined);
      setRunningPlan(undefined);
    }
  };

  const d = load.state === "ready" ? load.data : undefined;
  const tasks = useTasks(project);
  const openTask = useContext(OpenTask);
  const atClaude = tasks.load.state === "ready" ? tasks.load.tasks.filter(isFeature) : [];
  const count = (d?.features.length ?? 0) + atClaude.length;
  // Other skills, such as one about design, are no steps to follow.
  const hasSteps = !!d && (d.agents !== "missing" || d.skills.some((s) => Object.hasOwn(stepOfSkill, s.name.toLowerCase())));
  useEffect(() => {
    // Runs when the request or the data arrives; requested() clears it in App first, so the action runs once.
    if (!requested || !d) return;
    requested();
    setAdding(true);
  }, [requested, d]);
  const current = d?.features.find((f) => f.plan === selected) ?? d?.features[0];
  const failing = current?.checks.filter((c) => c.state === "error") ?? [];
  const hasScripts = current?.checks.some((c) => c.id.startsWith("script:"));

  const skills = d && (
    <section className={`${card} p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">Workflow as skills</h2>
        <button type="button" onClick={onEdit} className="cursor-pointer rounded-(--radius-sm) text-(length:--text-sm) text-accent-6 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4">
          Edit
        </button>
      </div>
      {d.skills.length ? (
        d.skills.map((s) => (
          <div key={s.name} className="border-b border-line py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className={`text-(length:--text-sm) ${s.off ? "text-fg-3" : ""} ${mono}`}>.claude/skills/{s.name}</span>
              {s.off && <Badge tone="neutral">Off</Badge>}
            </div>
            <div className="line-clamp-2 text-(length:--text-sm) text-fg-2" title={s.description}>
              {s.description}
            </div>
          </div>
        ))
      ) : (
        <p className="m-0 mt-1.5 text-fg-2">No skills in .claude/skills yet.</p>
      )}
      {!hasSteps ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
          <span>Design, Build, Check, Test, Ship</span>
          <Button onPress={onEdit}>Set up steps</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
            <span className="whitespace-nowrap">AGENTS.md for Codex</span>
            {d.agents === "synced" ? (
              <Badge tone="live">{agentsLabel.synced}</Badge>
            ) : (
              <span className="flex items-center gap-2">
                <Badge tone="warning">{agentsLabel[d.agents]}</Badge>
                {d.skills.length > 0 && (
                  <Button isDisabled={busy !== undefined} onPress={() => act("sync", "workflow.syncAgents")}>
                    {busy === "sync" ? "Updating…" : "Update"}
                  </Button>
                )}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
            <span>
              CI file
              {!d.ci.yaml && <span className="block text-(length:--text-sm) text-fg-2">{d.skills.length ? "Check and Test have no script from package.json" : "Save the steps first"}</span>}
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={d.ci.state === "synced" ? "live" : d.ci.state === "foreign" ? "neutral" : "warning"}>{ciLabel[d.ci.state]}</Badge>
              {d.ci.yaml && d.ci.state !== "synced" && (
                <Button isDisabled={busy !== undefined} onPress={() => (setCiError(undefined), setCiOpen(true))}>
                  {d.ci.state === "missing" ? "Create CI file" : d.ci.state === "differs" ? "Update CI file" : "View"}
                </Button>
              )}
            </span>
          </div>
        </>
      )}
    </section>
  );
  const claudeList = atClaude.length > 0 && (
    <div className="flex min-w-0 basis-full flex-col gap-4 pb-1">
      {atClaude.map((t) => (
        <section key={t.id} aria-label={t.title} className="flex flex-col gap-2">
          <div className="flex items-center gap-2.5 pl-1">
            <h2 className="m-0 min-w-0 truncate text-(length:--text-ui) font-semibold">{t.title}</h2>
            <span className="shrink-0 text-(length:--text-sm) text-fg-2">{labelOf(t)}</span>
            <Button variant={nextOf(t) ? "primary" : "secondary"} className="ml-auto" aria-label={`${nextOf(t) ?? "Open"}: ${t.title}`} onPress={() => openTask(t.id)}>
              {nextOf(t) ?? "Open"}
            </Button>
          </div>
          <Strip steps={stepsOf(t)} />
        </section>
      ))}
    </div>
  );
  const saveCi = async (yaml: string) => {
    setCiBusy(true);
    setCiError(undefined);
    try {
      setLoad({ state: "ready", data: await call<WorkflowOverview>("workflow.saveCi", { yaml }) });
      setCiOpen(false);
      onChange(); // a new file: Git reads again
    } catch (e) {
      setCiError((e as Error).message);
    } finally {
      setCiBusy(false);
    }
  };

  return (
    <>
      <TopBar crumbs={[project.name, "Workflows"]} detail={d && (count === 1 ? "1 running feature" : `${count} running features`)}>
        {d && <Button onPress={onEdit}>Edit workflow</Button>}
        {d && (
          <Button variant={count ? "primary" : "secondary"} onPress={() => setAdding(true)}>
            New feature
          </Button>
        )}
      </TopBar>
      {adding && (
        <FeatureDialog
          onSend={async (title, what) => openTask(await tasks.send(title, featurePrompt(project.name, title, what), [`feature:${slugOf(title) || "new"}`], true))}
          onOwn={async (title) => {
            setSelected(await call<string>("workflow.feature", { title }));
            onChange(); // another branch and a new plan: Git and Geheugen read again
            await fetch();
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {d?.ci.yaml && (
        <Dialog title={d.ci.state === "missing" ? "Create CI file" : d.ci.state === "differs" ? "Update CI file" : "CI file"} isOpen={ciOpen} isBusy={ciBusy} onClose={() => setCiOpen(false)}>
          <p className={`mt-2 mb-0 text-(length:--text-sm) text-fg-2 ${mono}`}>{d.ci.path}</p>
          <pre className={`m-0 mt-2 max-h-[50vh] overflow-auto rounded-(--radius-sm) bg-surface p-2 text-(length:--text-xs) ${mono}`}>{d.ci.yaml}</pre>
          {d.ci.state === "foreign" && <p className="mt-2 mb-0 text-fg-2">Rigora did not create this file. Rigora does not overwrite it.</p>}
          {ciError && <ErrorLine className="mt-2">{ciError}</ErrorLine>}
          <div className="mt-5 flex justify-end gap-2">
            <Button isDisabled={ciBusy} onPress={() => setCiOpen(false)}>
              {d.ci.state === "foreign" ? "Close" : "Cancel"}
            </Button>
            {d.ci.state !== "foreign" && (
              <Button variant="primary" isDisabled={ciBusy} onPress={() => saveCi(d.ci.yaml!)}>
                {ciBusy ? "Saving…" : "Save"}
              </Button>
            )}
          </div>
        </Dialog>
      )}
      {load.state === "loading" ? (
        <Panel title="Workflows">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Workflows">
          <PanelState error title="Could not read the workflows" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Try again</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          {!current ? (
            <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-3">
              {failed && (
                <div role="alert" className="text-(length:--text-sm) text-error-fg">
                  {failed}
                </div>
              )}
              {claudeList || (
                <Panel title="Features">
                  <PanelState title="Nothing is being built" text="Describe what you want. Claude reads your project and writes a plan, you approve it, and Claude builds it on a branch of its own.">
                    <Button variant="primary" onPress={() => setAdding(true)}>
                      New feature
                    </Button>
                  </PanelState>
                </Panel>
              )}
            </div>
          ) : (
            <>
              {claudeList}
              <nav aria-label="Running features" className="flex max-w-[260px] min-w-0 flex-[1_1_220px] flex-col gap-1.5">
                <div className="px-1 text-(length:--text-sm) text-fg-2">Running features</div>
                {d.features.map((f) => {
                  const on = f === current;
                  return (
                    <button
                      key={f.plan}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSelected(f.plan)}
                      className={`cursor-pointer rounded-(--radius-md) px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${on ? "bg-bg shadow-[0_0_0_1px_var(--color-line)]" : "hover:bg-surface-hover"}`}
                    >
                      <span className={`block ${on ? "font-semibold" : "font-medium"}`}>{f.title}</span>
                      <span className="block truncate text-(length:--text-xs) text-fg-2">
                        <span className={f.branch ? mono : ""}>{f.branch ?? "no branch yet"}</span> · step {f.steps.findIndex((x) => x.state === "current") + 1}
                      </span>
                    </button>
                  );
                })}
              </nav>
              <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-3">
                {failed && (
                  <div role="alert" className="text-(length:--text-sm) text-error-fg">
                    {failed}
                  </div>
                )}
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="m-0 text-(length:--text-lg) font-semibold">{current.title}</h1>
                  <span className="text-(length:--text-sm) text-fg-2">
                    <span className={current.branch ? mono : ""}>{current.branch ?? "no branch yet"}</span> · <span className={mono}>{current.plan}</span>
                  </span>
                </div>
                <section aria-label="Steps" className={`${card} px-4 py-3.5`}>
                  <ol className="m-0 flex list-none p-0">
                    {current.steps.map((s, i) => (
                      <li key={s.id} aria-current={s.state === "current" ? "step" : undefined} className={`flex items-start ${i < current.steps.length - 1 ? "flex-auto" : "flex-none"}`}>
                        <div className="flex min-w-[76px] flex-col items-center gap-1.5">
                          <span
                            className={`grid size-7 place-items-center rounded-full font-semibold ${s.state === "done" ? "bg-fg text-bg" : s.state === "current" ? "border-2 border-accent-6 text-accent-6" : "bg-surface-hover text-fg-2"}`}
                          >
                            {s.state === "done" ? (
                              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="m3.5 8.5 3 3 6-7" />
                              </svg>
                            ) : (
                              i + 1
                            )}
                          </span>
                          <span className={`font-semibold ${s.state === "todo" ? "text-fg-2" : ""}`}>{stepLabel[s.id]}</span>
                          <span className="text-(length:--text-xs) text-fg-2">{s.note ?? " "}</span>
                        </div>
                        {i < current.steps.length - 1 && <span aria-hidden="true" className={`mx-2 mt-3.5 h-0.5 min-w-4 flex-1 ${s.state === "done" ? "bg-fg" : "bg-line"}`} />}
                      </li>
                    ))}
                  </ol>
                </section>
                <section className={`${card} px-4 py-3.5`}>
                  <h2 className="m-0 text-(length:--text-ui) font-semibold">
                    Step {current.steps.findIndex((s) => s.state === "current") + 1} · {stepLabel[current.step]}
                  </h2>
                  <ul className="m-0 mt-1.5 list-none p-0">
                    {current.checks.map((c) => (
                      <li key={c.id} className="flex items-start gap-2.5 border-b border-line py-2 last:border-0">
                        <CheckMark state={runningPlan === current.plan && c.id.startsWith("script:") ? "running" : c.state} />
                        <div className="min-w-0 flex-1">
                          <div className={c.id.startsWith("script:") ? mono : ""}>{c.label}</div>
                          {c.detail && <div className={`text-(length:--text-sm) text-fg-2 ${c.state === "error" && c.detail.includes(":") ? mono : ""}`}>{runningPlan === current.plan && c.id.startsWith("script:") ? "running…" : c.detail}</div>}
                          {c.output && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-(length:--text-sm) text-fg-2">Output</summary>
                              <pre className={`m-0 mt-1 overflow-x-auto rounded-(--radius-sm) bg-surface p-2 text-(length:--text-xs) whitespace-pre-wrap ${mono}`}>{c.output}</pre>
                            </details>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {(failing.length > 0 || hasScripts) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {failing.length > 0 && (
                        <Button
                          variant="primary"
                          onPress={() =>
                            navigator.clipboard.writeText(promptFor(project.name, current)).then(
                              () => (setCopied(true), setTimeout(() => setCopied(false), 1500)),
                              () => setFailed("Could not copy."),
                            )
                          }
                        >
                          {copied ? "Copied" : "Copy prompt"}
                        </Button>
                      )}
                      {hasScripts && (
                        <Button isDisabled={busy !== undefined || !current.checkedOut} onPress={() => act("run", "workflow.run", { plan: current.plan })}>
                          {busy === "run" ? "Running checks…" : "Run checks again"}
                        </Button>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
          <aside className="flex max-w-[300px] min-w-0 flex-[1_1_260px] flex-col gap-3">{skills}</aside>
        </div>
      )}
    </>
  );
}
