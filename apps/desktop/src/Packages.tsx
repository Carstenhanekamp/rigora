import type { InstallStep, PackagesOverview, Project, RecipeChange, RecipeStatus } from "@rigora/protocol";
import { HIDDEN } from "@rigora/mcp/task-prompt";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { type ReactNode, useEffect, useState } from "react";
import { openFile } from "./editor.ts";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; data: PackagesOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const field = "w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";
const label = "mb-1 block text-(length:--text-sm) font-medium text-fg-2";
const pre = `m-0 mt-1.5 max-h-64 overflow-auto rounded-(--radius-sm) bg-surface p-2.5 text-(length:--text-xs) leading-relaxed whitespace-pre-wrap break-all ${mono}`;
// The characters the MCP answer strips (zero-width, text direction, control) shown as a token, so a recipe cannot hide text here.
const visible = (s: string) => s.replace(HIDDEN, (c) => (c === "\n" || c === "\t" ? c : `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 font-semibold">{title}</div>
      {children}
    </div>
  );
}

function Lines({ items, numbered, code }: { items: ReactNode[]; numbered?: boolean; code?: boolean }) {
  return (
    <ol className="m-0 list-none p-0">
      {items.map((t, i) => (
        <li key={i} className={`flex gap-2.5 border-b border-line py-1.5 last:border-0 ${code ? `break-all ${mono}` : "break-words"}`}>
          {numbered && (
            <span aria-hidden="true" className="grid size-5 flex-none place-items-center rounded-full bg-surface-hover text-(length:--text-xs) font-semibold">
              {i + 1}
            </span>
          )}
          <span className="min-w-0 flex-1">{t}</span>
        </li>
      ))}
    </ol>
  );
}

// Bekijk recept: the whole recipe, for Rigora's recipes and the project's alike.
function RecipeDialog({ r, project, onClose }: { r?: RecipeStatus; project: Project; onClose: () => void }) {
  const [failed, setFailed] = useState<string>();
  const d = r?.detail;
  return (
    <Dialog title={r ? `Recept ${r.name}` : ""} isOpen={!!r} onClose={() => (setFailed(undefined), onClose())}>
      {r && d && (
        <div className="mt-3 flex flex-col gap-4">
          <div className="flex items-center gap-2 text-(length:--text-sm) text-fg-2">
            {r.category}
            {r.file && (
              <>
                <Badge>Eigen</Badge>
                <span className={mono}>{r.file}</span>
              </>
            )}
          </div>
          {d.steps.length > 0 && (
            <Section title="Stappen">
              <Lines numbered items={d.steps} />
            </Section>
          )}
          {d.files.map((f) => (
            <Section key={f.path} title="Bestand">
              <div className={`mb-1 text-(length:--text-sm) text-fg-2 ${mono}`}>{f.path}</div>
              <pre className={`m-0 max-h-64 overflow-auto rounded-(--radius-sm) bg-surface p-2.5 text-(length:--text-xs) leading-relaxed ${mono}`}>{f.text}</pre>
            </Section>
          ))}
          {d.append.length > 0 && (
            <Section title="Regels">
              <Lines items={d.append.map((a) => <><span className={mono}>{a.path}</span>: <span className={mono}>{a.lines.join(" ")}</span></>)} />
            </Section>
          )}
          {d.packages.length > 0 && (
            <Section title="Pakketten">
              <Lines code items={d.packages} />
            </Section>
          )}
          {d.commands.length > 0 && (
            <Section title="Commando's">
              <Lines code items={d.commands} />
            </Section>
          )}
          {d.manual.length > 0 && (
            <Section title="Zelf doen">
              <Lines items={d.manual} />
            </Section>
          )}
          {failed && (
            <div role="alert" className="text-(length:--text-sm) text-error-fg">
              {failed}
            </div>
          )}
          <div className="flex justify-end gap-2">
            {r.file && <Button onPress={() => openFile(project.path, r.file!).catch((e) => setFailed(String(e)))}>Open in editor</Button>}
            <Button variant="primary" onPress={onClose}>
              Sluiten
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// A project recipe comes from the repository, which anyone who can push can change (decision 0067): show every change first.
function ConfirmDialog({ r, onClose, onConfirm }: { r?: RecipeStatus; onClose: () => void; onConfirm: (r: RecipeStatus) => void }) {
  // install commands are [pm, add|install, ...flags, ...names]; names are bare, so the package manager takes the latest version
  const packages = r?.changes.flatMap((c) => (c.kind === "install" ? c.command.slice(2).filter((a) => !a.startsWith("-")) : [])) ?? [];
  return (
    <Dialog title={r ? `${visible(r.name)} installeren` : ""} isOpen={!!r} onClose={onClose}>
      {r && (
        <div className="mt-3 flex flex-col gap-4">
          <p className="m-0">
            Dit recept komt uit het project (<span className={mono}>{r.file}</span>), niet van Rigora.
          </p>
          <Section title="Wat het doet">
            <Lines
              items={r.changes.map((c, i) => (
                <span key={i}>
                  {c.kind === "append" ? (
                    <>
                      Voegt aan <span className={mono}>{c.path}</span> toe:
                    </>
                  ) : c.kind === "manual" ? (
                    <>Zelf doen: {visible(c.text)}</>
                  ) : (
                    <Change c={c} />
                  )}
                  {/* the exact text the key pins, not the recipe template; one line per line */}
                  {(c.kind === "create" || c.kind === "append") && <pre className={pre}>{visible(c.kind === "create" ? c.text : c.lines.join("\n"))}</pre>}
                </span>
              ))}
            />
          </Section>
          {packages.length > 0 && (
            <Section title="Pakketten">
              <Lines code items={packages.map((p) => `${p}@latest`)} />
              <p className="m-0 mt-1.5 text-(length:--text-sm) text-fg-2">Bij het installeren draaien de installatiescripts van deze pakketten.</p>
            </Section>
          )}
          <div className="flex justify-end gap-2">
            <Button onPress={onClose}>Annuleren</Button>
            <Button variant="primary" onPress={() => (onClose(), onConfirm(r))}>
              Installeren
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// Eigen recept toevoegen: writes a starter .rigora/recipes/<naam>.json and opens it in the editor.
function AddDialog({ project, onClose, onAdded }: { project: Project; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [steps, setSteps] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const file = await call<string>("packages.add", { name, category, steps: steps.split("\n") });
      onAdded();
      await openFile(project.path, file);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Eigen recept toevoegen" isOpen isBusy={busy} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), void submit())} className="mt-4 flex flex-col gap-3">
        <label className="block">
          <span className={label}>Naam</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${field} h-(--size-input)`} />
        </label>
        <label className="block">
          <span className={label}>Categorie</span>
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Vindbaarheid" className={`${field} h-(--size-input)`} />
        </label>
        <label className="block">
          <span className={label}>Stappen, één per regel</span>
          <textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={4} className={`${field} py-1.5`} />
        </label>
        {error && (
          <div role="alert" className="text-(length:--text-sm) text-error-fg">
            {error}
          </div>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button onPress={onClose} isDisabled={busy}>
            Annuleren
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !name.trim() || !category.trim()}>
            {busy ? "Maken…" : "Toevoegen"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Change({ c }: { c: RecipeChange }) {
  if (c.kind === "create") return <>Maakt <span className={mono}>{c.path}</span></>;
  if (c.kind === "keep") return <><span className={mono}>{c.path}</span> bestaat al en blijft staan</>;
  if (c.kind === "append") return <>Voegt aan <span className={mono}>{c.path}</span> toe: <span className={mono}>{c.lines.join(" ")}</span></>;
  if (c.kind === "script") return <>Script <span className={mono}>{c.name}</span> in <span className={mono}>package.json</span></>;
  if (c.kind === "install" || c.kind === "exec") return <>Voert uit: <span className={mono}>{c.command.join(" ")}</span></>;
  return <>Zelf doen: {c.text}</>;
}

function StepMark({ state }: { state: InstallStep["state"] }) {
  return (
    <span className="mt-0.5 flex-none">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="1.6" className={state === "done" ? "stroke-live-fg" : state === "error" ? "stroke-error-fg" : state === "manual" ? "stroke-warning-fg" : "stroke-fg-3"}>
        {state === "done" ? <path d="m3.5 8.5 3 3 6-7" /> : state === "error" ? <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" /> : state === "manual" ? <path d="M8 4v5M8 11.5v.5" /> : <path d="M4 8h8" />}
      </svg>
      <span className="sr-only">{{ done: "gedaan", error: "mislukt", manual: "zelf doen", skipped: "overgeslagen" }[state]}</span>
    </span>
  );
}

// Board Pakketten (4.4): recipes, what the project has, and what installing one changes. Nothing changes before Installeer.
export function PackagesPage({ project }: { project: Project }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [filter, setFilter] = useState<"all" | "installed">("all");
  const [selected, setSelected] = useState<string>();
  const [viewing, setViewing] = useState<RecipeStatus>();
  const [confirming, setConfirming] = useState<RecipeStatus>();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [result, setResult] = useState<{ id: string; steps: InstallStep[] }>();

  const fetch = () =>
    call<PackagesOverview | null>("packages.get").then(
      (data) => setLoad(data ? { state: "ready", data } : { state: "error", message: "Geen project geopend." }),
      (e) => setLoad({ state: "error", message: (e as Error).message }),
    );
  useEffect(() => void fetch(), []);

  const d = load.state === "ready" ? load.data : undefined;
  const list = d?.recipes.filter((r) => filter === "all" || r.installed) ?? [];
  const current: RecipeStatus | undefined = list.find((r) => r.id === selected) ?? list.find((r) => !r.installed) ?? list[0];
  const steps = result?.id === current?.id ? result?.steps : undefined;
  const select = (id: string) => (setSelected(id), setProblem(undefined));

  const install = async (r: RecipeStatus) => {
    setBusy(true);
    setProblem(undefined);
    setSelected(r.id); // keeps the results in view when the recipe moves to installed
    try {
      setResult({ id: r.id, steps: await call<InstallStep[]>("packages.install", { id: r.id, key: r.key }) });
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
      await fetch(); // a stale plan shows its new steps
    }
  };

  // Runs the failed exec steps again (Playwright's browser) and puts their outcome in place of the old ones.
  const retry = async (id: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const again = await call<InstallStep[]>("packages.retry", { id });
      setResult((r) => r && { id, steps: [...r.steps.filter((s) => !s.retry), ...again] });
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar crumbs={[project.name, "Pakketten"]} detail={d && `${d.recipes.length} pakketten · ${d.recipes.filter((r) => r.installed).length} geïnstalleerd`}>
        {d && (
          <Segmented
            label="Filter"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: "Alles" },
              { id: "installed", label: "Geïnstalleerd" },
            ]}
          />
        )}
      </TopBar>
      {load.state === "loading" ? (
        <Panel title="Pakketten">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Pakketten">
          <PanelState error title="Pakketten konden niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : !current ? (
        <Panel title="Pakketten">
          <PanelState title="Nog niets geïnstalleerd" text="Rigora vindt in dit project geen van de pakketten uit de recepten.">
            <Button onPress={() => setFilter("all")}>Alles tonen</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          {d.refused.length > 0 && (
            <div role="alert" className={`${card} basis-full p-3.5 text-(length:--text-sm)`}>
              <div className="mb-1 font-semibold text-error-fg">Eigen recepten niet geladen</div>
              {d.refused.map((x) => (
                <div key={x.file} className="break-words">
                  <span className={mono}>{x.file}</span>: <span className="text-fg-2">{x.reason}</span>
                </div>
              ))}
            </div>
          )}
          <div className="grid min-w-0 flex-[999_1_560px] grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {list.map((r) => {
              const on = r === current;
              return (
                <div
                  key={r.id}
                  onClick={() => select(r.id)}
                  className={`flex cursor-pointer flex-col gap-2 rounded-(--radius-md) border bg-bg p-3.5 ${on ? "border-fg shadow-[inset_0_0_0_0.5px_var(--color-fg)]" : "border-line"}`}
                >
                  <span className="flex items-center gap-1.5 text-(length:--text-sm) font-medium text-fg-2">
                    {r.category}
                    {r.file && <Badge>Eigen</Badge>}
                  </span>
                  <button type="button" aria-pressed={on} onClick={() => select(r.id)} className="cursor-pointer rounded-sm text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                    {r.name}
                  </button>
                  {/* Installeer on a card only selects it: the panel shows every change and has the button that applies them. */}
                  <span className="mt-auto">{r.installed ? <Badge tone="live">Geïnstalleerd</Badge> : <Button onPress={() => select(r.id)}>Installeer</Button>}</span>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex min-h-24 cursor-pointer items-center justify-center rounded-(--radius-md) border border-dashed border-line bg-transparent p-3.5 font-medium text-fg-2 outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent-4"
            >
              Eigen recept toevoegen
            </button>
          </div>
          <aside aria-label="Recept" className={`${card} flex max-w-[320px] min-w-0 flex-[1_1_280px] flex-col gap-3 p-4`}>
            <div>
              <div className="text-(length:--text-sm) font-medium text-fg-2">Recept</div>
              <h2 className="m-0 mt-0.5 text-(length:--text-md) font-semibold">{current.name}</h2>
            </div>
            {problem && (
              <div role="alert" className="text-(length:--text-sm) text-error-fg">
                {problem}
              </div>
            )}
            {steps ? (
              <ul className="m-0 list-none p-0">
                {steps.map((s, i) => (
                  <li key={i} className="flex items-start gap-2.5 border-b border-line py-2 last:border-0">
                    <StepMark state={s.state} />
                    <div className="min-w-0 flex-1">
                      <div className={s.label.includes("/") || s.label.includes(".") ? `break-all ${mono}` : undefined}>{s.label}</div>
                      <div className="text-(length:--text-sm) whitespace-pre-wrap text-fg-2">{s.detail}</div>
                      {s.retry && (
                        <Button className="mt-2" isDisabled={busy} onPress={() => retry(current.id)}>
                          {busy ? "Bezig…" : "Opnieuw"}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : current.installed ? (
              <>
                <div className="text-(length:--text-sm) text-fg-2">
                  Gevonden: <span className={mono}>{current.found}</span>
                </div>
                <div>
                  <Button onPress={() => setViewing(current)}>Bekijk recept</Button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <div className="mb-0.5 font-semibold">Stappen</div>
                  <ol className="m-0 list-none p-0">
                    {current.changes.map((c, i) => (
                      <li key={i} className="flex gap-2.5 border-b border-line py-2 last:border-0">
                        <span aria-hidden="true" className="grid size-5 flex-none place-items-center rounded-full bg-surface-hover text-(length:--text-xs) font-semibold">
                          {i + 1}
                        </span>
                        <span className="min-w-0 break-words">
                          <Change c={c} />
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" isDisabled={busy} onPress={() => (current.file ? setConfirming(current) : install(current))}>
                    {busy ? "Installeren…" : "Installeer"}
                  </Button>
                  <Button onPress={() => setViewing(current)}>Bekijk recept</Button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
      <RecipeDialog r={viewing} project={project} onClose={() => setViewing(undefined)} />
      <ConfirmDialog r={confirming} onClose={() => setConfirming(undefined)} onConfirm={(r) => void install(r)} />
      {adding && <AddDialog project={project} onClose={() => setAdding(false)} onAdded={() => void fetch()} />}
    </>
  );
}
