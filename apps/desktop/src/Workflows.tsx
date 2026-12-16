import type { CheckItem, Feature, Project, StepId, WorkflowOverview } from "@rigora/protocol";
import { Badge, Button, Dialog, ErrorLine, Panel, PanelSkeleton, PanelState, TopBar } from "@rigora/ui";
import { slugOf } from "@rigora/core/slug";
import { useEffect, useState } from "react";
import { NewDialog } from "./Memory.tsx";
import { useBusy } from "./running.ts";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; data: WorkflowOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const stepLabel: Record<StepId, string> = { design: "Ontwerpen", build: "Bouwen", check: "Checken", test: "Testen", ship: "Uitrollen" };
const agentsLabel = { synced: "Gesynchroniseerd", outdated: "Verouderd", missing: "Ontbreekt" } as const;
const ciLabel = { synced: "Gesynchroniseerd", differs: "Verschilt", missing: "Ontbreekt", foreign: "Niet van Rigora" } as const;

function CheckMark({ state }: { state: CheckItem["state"] }) {
  const label = { ok: "geslaagd", error: "mislukt", running: "bezig", none: "niet gedraaid" }[state];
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
    `Deze checks falen op ${f.branch ?? f.title} in ${project} (stap ${stepLabel[f.step]} van ${f.plan}):`,
    ...f.checks.filter((c) => c.state === "error").map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ""}${c.output ? `:\n${c.output}` : ""}`),
    "Los ze op volgens de werkwijze en laat daarna weten wat je hebt aangepast.",
  ].join("\n");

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
      (data) => setLoad(data ? { state: "ready", data } : { state: "error", message: "Geen project geopend." }),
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
        <h2 className="m-0 text-(length:--text-ui) font-semibold">Werkwijze als skills</h2>
        <button type="button" onClick={onEdit} className="cursor-pointer rounded-(--radius-sm) text-(length:--text-sm) text-accent-6 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4">
          Bewerken
        </button>
      </div>
      {d.skills.length ? (
        d.skills.map((s) => (
          <div key={s.name} className="border-b border-line py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className={`text-(length:--text-sm) ${s.off ? "text-fg-3" : ""} ${mono}`}>.claude/skills/{s.name}</span>
              {s.off && <Badge tone="neutral">Uit</Badge>}
            </div>
            <div className="line-clamp-2 text-(length:--text-sm) text-fg-2" title={s.description}>
              {s.description}
            </div>
          </div>
        ))
      ) : (
        <p className="m-0 mt-1.5 text-fg-2">Nog geen skills in .claude/skills.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
        <span className="whitespace-nowrap">AGENTS.md voor Codex</span>
        {d.agents === "synced" ? (
          <Badge tone="live">{agentsLabel.synced}</Badge>
        ) : (
          <span className="flex items-center gap-2">
            <Badge tone="warning">{agentsLabel[d.agents]}</Badge>
            {d.skills.length > 0 && (
              <Button isDisabled={busy !== undefined} onPress={() => act("sync", "workflow.syncAgents")}>
                {busy === "sync" ? "Bijwerken…" : "Bijwerken"}
              </Button>
            )}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
        <span>
          CI-bestand
          {!d.ci.yaml && <span className="block text-(length:--text-sm) text-fg-2">{d.skills.length ? "Checken en Testen hebben geen script uit package.json" : "Sla eerst de stappen op"}</span>}
        </span>
        <span className="flex items-center gap-2">
          <Badge tone={d.ci.state === "synced" ? "live" : d.ci.state === "foreign" ? "neutral" : "warning"}>{ciLabel[d.ci.state]}</Badge>
          {d.ci.yaml && d.ci.state !== "synced" && (
            <Button isDisabled={busy !== undefined} onPress={() => (setCiError(undefined), setCiOpen(true))}>
              {d.ci.state === "missing" ? "CI-bestand maken" : d.ci.state === "differs" ? "CI-bestand bijwerken" : "Bekijken"}
            </Button>
          )}
        </span>
      </div>
    </section>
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
      <TopBar crumbs={[project.name, "Werkwijzen"]} detail={d && `${d.features.length === 1 ? "1 lopende feature" : `${d.features.length} lopende features`}`}>
        {d && <Button onPress={onEdit}>Bewerk werkwijze</Button>}
        {d && (
          <Button variant="primary" onPress={() => setAdding(true)}>
            Nieuwe feature
          </Button>
        )}
      </TopBar>
      {adding && (
        <NewDialog
          title="Nieuwe feature"
          submit="Maken en wisselen"
          detail={(name) => (
            <>
              Branch <span className={mono}>feature/{slugOf(name)}</span> en een plan in <span className={mono}>.rigora/plans</span>
            </>
          )}
          onSubmit={async (title) => {
            setSelected(await call<string>("workflow.feature", { title }));
            onChange(); // another branch and a new plan: Git and Geheugen read again
            await fetch();
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {d?.ci.yaml && (
        <Dialog title={d.ci.state === "missing" ? "CI-bestand maken" : d.ci.state === "differs" ? "CI-bestand bijwerken" : "CI-bestand"} isOpen={ciOpen} isBusy={ciBusy} onClose={() => setCiOpen(false)}>
          <p className={`mt-2 mb-0 text-(length:--text-sm) text-fg-2 ${mono}`}>{d.ci.path}</p>
          <pre className={`m-0 mt-2 max-h-[50vh] overflow-auto rounded-(--radius-sm) bg-surface p-2 text-(length:--text-xs) ${mono}`}>{d.ci.yaml}</pre>
          {d.ci.state === "foreign" && <p className="mt-2 mb-0 text-fg-2">Dit bestand is niet door Rigora gemaakt. Rigora overschrijft het niet.</p>}
          {ciError && <ErrorLine className="mt-2">{ciError}</ErrorLine>}
          <div className="mt-5 flex justify-end gap-2">
            <Button isDisabled={ciBusy} onPress={() => setCiOpen(false)}>
              {d.ci.state === "foreign" ? "Sluiten" : "Annuleren"}
            </Button>
            {d.ci.state !== "foreign" && (
              <Button variant="primary" isDisabled={ciBusy} onPress={() => saveCi(d.ci.yaml!)}>
                {ciBusy ? "Opslaan…" : "Opslaan"}
              </Button>
            )}
          </div>
        </Dialog>
      )}
      {load.state === "loading" ? (
        <Panel title="Werkwijzen">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Werkwijzen">
          <PanelState error title="Werkwijzen konden niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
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
              <Panel title="Werkwijzen">
                <PanelState title="Geen lopende feature" text="Een feature begint met een plan in .rigora/plans/. Vraag je AI-tool om met de ontwerpstap te beginnen; dan verschijnt hij hier met zijn stappen." />
              </Panel>
            </div>
          ) : (
            <>
              <nav aria-label="Lopende features" className="flex max-w-[260px] min-w-0 flex-[1_1_220px] flex-col gap-1.5">
                <div className="px-1 text-(length:--text-sm) text-fg-2">Lopende features</div>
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
                        <span className={f.branch ? mono : ""}>{f.branch ?? "nog geen branch"}</span> · stap {f.steps.findIndex((x) => x.state === "current") + 1}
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
                    <span className={current.branch ? mono : ""}>{current.branch ?? "nog geen branch"}</span> · <span className={mono}>{current.plan}</span>
                  </span>
                </div>
                <section aria-label="Stappen" className={`${card} px-4 py-3.5`}>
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
                    Stap {current.steps.findIndex((s) => s.state === "current") + 1} · {stepLabel[current.step]}
                  </h2>
                  <ul className="m-0 mt-1.5 list-none p-0">
                    {current.checks.map((c) => (
                      <li key={c.id} className="flex items-start gap-2.5 border-b border-line py-2 last:border-0">
                        <CheckMark state={runningPlan === current.plan && c.id.startsWith("script:") ? "running" : c.state} />
                        <div className="min-w-0 flex-1">
                          <div className={c.id.startsWith("script:") ? mono : ""}>{c.label}</div>
                          {c.detail && <div className={`text-(length:--text-sm) text-fg-2 ${c.state === "error" && c.detail.includes(":") ? mono : ""}`}>{runningPlan === current.plan && c.id.startsWith("script:") ? "draait…" : c.detail}</div>}
                          {c.output && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-(length:--text-sm) text-fg-2">Uitvoer</summary>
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
                              () => setFailed("Kopiëren lukte niet."),
                            )
                          }
                        >
                          {copied ? "Gekopieerd" : "Fouten naar Claude"}
                        </Button>
                      )}
                      {hasScripts && (
                        <Button isDisabled={busy !== undefined || !current.checkedOut} onPress={() => act("run", "workflow.run", { plan: current.plan })}>
                          {busy === "run" ? "Checks draaien…" : "Draai checks opnieuw"}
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
