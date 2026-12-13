import type { InstallStep, PackagesOverview, Project, RecipeChange, RecipeStatus } from "@rigora/protocol";
import { Badge, Button, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { useEffect, useState } from "react";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; data: PackagesOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";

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
  const [showFiles, setShowFiles] = useState(false);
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
  const select = (id: string) => (setSelected(id), setShowFiles(false), setProblem(undefined));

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
          <div className="grid min-w-0 flex-[999_1_560px] grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {list.map((r) => {
              const on = r === current;
              return (
                <div
                  key={r.id}
                  onClick={() => select(r.id)}
                  className={`flex cursor-pointer flex-col gap-2 rounded-(--radius-md) bg-bg p-3.5 ${on ? "shadow-[0_0_0_1.5px_var(--color-fg)]" : "border border-line"}`}
                >
                  <span className="text-(length:--text-sm) font-medium text-fg-2">{r.category}</span>
                  <button type="button" aria-pressed={on} onClick={() => select(r.id)} className="cursor-pointer rounded-sm text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                    {r.name}
                  </button>
                  {/* Installeer on a card only selects it: the panel shows every change and has the button that applies them. */}
                  <span className="mt-auto">{r.installed ? <Badge tone="live">Geïnstalleerd</Badge> : <Button onPress={() => select(r.id)}>Installeer</Button>}</span>
                </div>
              );
            })}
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
              <div className="text-(length:--text-sm) text-fg-2">
                Gevonden: <span className={mono}>{current.found}</span>
              </div>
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
                {showFiles &&
                  current.changes.map((c) =>
                    c.kind === "create" ? (
                      <div key={c.path}>
                        <div className={`mb-1 text-(length:--text-sm) text-fg-2 ${mono}`}>{c.path}</div>
                        <pre className={`m-0 max-h-64 overflow-auto rounded-(--radius-sm) bg-surface p-2.5 text-(length:--text-xs) leading-relaxed ${mono}`}>{c.text}</pre>
                      </div>
                    ) : null,
                  )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" isDisabled={busy} onPress={() => install(current)}>
                    {busy ? "Installeren…" : "Installeer"}
                  </Button>
                  {current.changes.some((c) => c.kind === "create") && <Button onPress={() => setShowFiles(!showFiles)}>{showFiles ? "Verberg recept" : "Bekijk recept"}</Button>}
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
