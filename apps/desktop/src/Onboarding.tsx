import type { IndexStatus, McpClientId, McpProfile } from "@rigora/protocol";
import { Badge, Button, PanelSkeleton, Segmented } from "@rigora/ui";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { State } from "./App.tsx";
import { profileLabel, useMcp } from "./Mcp.tsx";
import { call } from "./sidecar.ts";

// First-run onboarding (plan 0039, boards Onboarding 1–4): Start, Project, AI-tools, Indexeren.
// The project is opened with the app's own openProject, so the sidebar, index and pages follow it.
export type Step = 1 | 2 | 3 | 4;

const STEPS = ["Start", "Project", "AI-tools", "Indexeren"];
const mono = "font-(family-name:--font-mono)";
const field = `h-(--size-input) w-full min-w-0 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 ${mono}`;
const label = "mb-1.5 block text-(length:--text-ui) font-medium";
const check = (
  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m5 10.5 3.2 3L15 6.5" />
  </svg>
);

export function Onboarding({ start, state, index, onOpen, onDone }: { start: Step; state: State; index?: IndexStatus; onOpen: (path: string) => Promise<void>; onDone: () => void }) {
  const [step, setStep] = useState<Step>(start);
  const [picked, setPicked] = useState(false); // a project opened in this flow, not one that was already open
  const project = state.status === "ready" ? state.project : undefined;
  // Back from the step the onboarding was opened at (Project toevoegen… in the switcher) closes it.
  const back = () => (step === start ? onDone() : setStep((step - 1) as Step));
  const next = () => setStep((step + 1) as Step);

  return (
    <div className="flex h-full flex-col overflow-hidden p-3">
      {/* Leaves room for the macOS traffic lights and drags the window, like the sidebar's top strip. */}
      <header data-tauri-drag-region className="flex h-(--size-topbar) shrink-0 items-center gap-2.5 pl-[84px]">
        <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg bg-linear-to-b from-accent-6 to-black font-semibold text-white">
          r
        </span>
        <span className="font-semibold">Rigora</span>
        <Button variant="ghost" className="ml-auto" onPress={onDone}>
          Overslaan
        </Button>
      </header>
      <main className="flex min-h-0 flex-1 justify-center overflow-y-auto px-4 pt-4 pb-14">
        <div className="my-auto flex w-full max-w-[600px] flex-col gap-5">
          <Stepper step={step} />
          {step === 1 ? (
            <StartStep />
          ) : step === 2 ? (
            <ProjectStep state={state} picked={picked} onOpen={(path) => (setPicked(true), onOpen(path))} />
          ) : step === 3 && project ? (
            <ToolsStep key={project.path} />
          ) : (
            <IndexStep state={state} index={index} />
          )}
          <div className="flex items-center justify-between">
            {step > 1 ? (
              <Button onPress={back}>
                Terug
              </Button>
            ) : (
              <span />
            )}
            {step < 4 ? (
              <Button variant="primary" isDisabled={step === 2 && !(picked && project)} onPress={next}>
                Verder
              </Button>
            ) : (
              <Button variant="primary" onPress={onDone}>
                Naar het overzicht
              </Button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function Stepper({ step }: { step: Step }) {
  return (
    <ol aria-label={`Stap ${step} van 4`} className="m-0 flex list-none items-center justify-center gap-2 p-0 text-(length:--text-ui) text-fg-3">
      {STEPS.map((name, i) => {
        const n = i + 1;
        const done = n < step;
        return (
          <li key={name} aria-current={n === step ? "step" : undefined} className={`flex items-center gap-2 ${n === step ? "font-medium text-fg" : done ? "text-fg-2" : ""}`}>
            {i > 0 && <span aria-hidden="true" className={`h-[1.5px] w-7 ${done || n === step ? "bg-fg" : "bg-line"}`} />}
            <span className={`grid size-[22px] place-items-center rounded-full text-(length:--text-sm) font-semibold ${done ? "bg-fg text-bg" : n === step ? "shadow-[inset_0_0_0_1.5px_var(--text)]" : "shadow-[inset_0_0_0_1.5px_var(--line)]"}`}>
              {done ? check : n}
            </span>
            {name}
          </li>
        );
      })}
    </ol>
  );
}

function Card({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="rounded-(--radius-sidebar) bg-surface p-2">
      <div className="px-4.5 pt-4.5 pb-3.5">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 mb-0 text-fg-2">{text}</p>
      </div>
      <div className="flex flex-col gap-4 rounded-(--radius-panel) border border-line bg-bg p-5">{children}</div>
    </section>
  );
}

// A choice card from board Onboarding 1; the only one that can be picked is already picked.
function Choice({ title, text, on, disabled, icon, badge }: { title: string; text: string; on?: boolean; disabled?: boolean; icon: ReactNode; badge?: string }) {
  return (
    <div aria-disabled={disabled || undefined} className={`flex items-start gap-3 rounded-(--radius-card) p-3.5 ${on ? "shadow-[0_0_0_1.5px_var(--accent-6)]" : "shadow-[0_0_0_1px_var(--line)]"} ${disabled ? "opacity-60" : ""}`}>
      <span className={`grid size-8 shrink-0 place-items-center rounded-[9px] ${on ? "bg-linear-to-b from-accent-5 to-accent-6 text-white" : "bg-surface-hover text-fg-2"}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-semibold">
          {title}
          {badge && <Badge>{badge}</Badge>}
        </span>
        <span className="block text-fg-2">{text}</span>
      </span>
      {!disabled && <span aria-hidden="true" className={`mt-0.5 size-4 shrink-0 rounded-full ${on ? "shadow-[inset_0_0_0_5px_var(--accent-6)]" : "shadow-[inset_0_0_0_1.5px_var(--line)]"}`} />}
    </div>
  );
}

// Decision 0061: only Lokaal works; Zelf gehost waits for the server sync, Cloud is not in this repo.
function StartStep() {
  return (
    <Card title="Welkom bij Rigora" text="Kies hoe je werkt.">
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        <li>
          <Choice
            on
            title="Lokaal"
            text="Alles blijft op deze computer. Geen account nodig."
            icon={
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="14" height="9.5" rx="1.5" />
                <path d="M1.5 16.5h17" />
              </svg>
            }
          />
        </li>
        <li>
          <Choice
            disabled
            badge="Binnenkort"
            title="Zelf gehost"
            text="Je eigen server op een VPS of homeserver. Voor teams: gedeeld geheugen en synchronisatie."
            icon={
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2.5" y="3" width="15" height="6" rx="1.5" />
                <rect x="2.5" y="11" width="15" height="6" rx="1.5" />
                <path d="M5.5 6h.5M5.5 14h.5" />
              </svg>
            }
          />
        </li>
      </ul>
    </Card>
  );
}

// Decision 0062: an existing folder or a clone with the user's own git access; no deploy keys, tokens or recipes yet.
function ProjectStep({ state, picked, onOpen }: { state: State; picked: boolean; onOpen: (path: string) => Promise<void> }) {
  const [source, setSource] = useState<"map" | "repo">("map");
  const [url, setUrl] = useState("");
  const [parent, setParent] = useState<string>();
  const [cloning, setCloning] = useState(false);
  const [failed, setFailed] = useState<string>();

  // A clone that ends after Terug, Overslaan, another source or a picked folder is not opened.
  const ticket = useRef(0);
  useEffect(() => () => void ticket.current++, []);
  const pickFolder = async () => {
    const path = await open({ directory: true, title: "Project openen" });
    if (typeof path === "string") (ticket.current++, await onOpen(path));
  };
  const pickParent = async () => {
    const path = await open({ directory: true, title: "Clonen naar" });
    if (typeof path === "string") setParent(path);
  };
  const clone = async () => {
    const mine = ++ticket.current;
    setCloning(true);
    setFailed(undefined);
    await call<string>("project.clone", { url, parent })
      .then(
        (dest) => void (mine === ticket.current && onOpen(dest)),
        (e) => void (mine === ticket.current && setFailed((e as Error).message)),
      )
      .finally(() => mine === ticket.current && setCloning(false));
  };

  const path = state.status === "ready" ? state.project.path : state.status === "none" ? undefined : state.path;
  return (
    <Card title="Project toevoegen" text="Open een bestaande site of clone een repository.">
      <div>
        <Segmented
          label="Bron"
          value={source}
          onChange={(s) => (ticket.current++, setSource(s), setFailed(undefined), setCloning(false))}
          options={[
            { id: "map", label: "Map openen" },
          { id: "repo", label: "Repository clonen" },
          ]}
        />
      </div>
      {source === "map" ? (
        <div>
          <span className={label}>Map</span>
          <div className="flex gap-2">
            <input readOnly aria-label="Map" value={picked && path ? path : ""} placeholder="Nog geen map gekozen" className={field} />
            <Button onPress={pickFolder}>
              Kiezen…
            </Button>
          </div>
        </div>
      ) : (
        <>
          <label>
            <span className={label}>Repository</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="github.com/eigenaar/repository" spellCheck={false} autoCapitalize="off" autoCorrect="off" className={field} />
          </label>
          <div>
            <span className={label}>Clonen naar</span>
            <div className="flex gap-2">
              <input readOnly aria-label="Clonen naar" value={parent ?? ""} placeholder="Nog geen map gekozen" className={field} />
              <Button onPress={pickParent}>
                Kiezen…
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3">
            {failed && (
              <span role="alert" className="mr-auto text-error-fg">
                {failed}
              </span>
            )}
            <Button isDisabled={!url.trim() || !parent || cloning} onPress={clone}>
              {cloning ? "Clonen…" : "Clonen"}
            </Button>
          </div>
        </>
      )}
      {picked && state.status !== "none" && <Found state={state} />}
    </Card>
  );
}

function Found({ state }: { state: Exclude<State, { status: "none" }> }) {
  if (state.status === "loading") return <div className="rounded-(--radius-md) bg-surface px-3 py-2.5 text-fg-2">Project lezen…</div>;
  if (state.status === "error")
    return (
      <div role="alert" className="rounded-(--radius-md) bg-surface px-3 py-2.5 text-error-fg">
        {state.message}
      </div>
    );
  const p = state.project;
  const rows: [string, string][] = [
    [p.name, `${p.fileCount.toLocaleString("nl-NL")} bestanden`],
    ...(p.framework === "nextjs" ? ([["Next.js", "gezien in package.json"]] as [string, string][]) : []),
    ...(p.payload ? ([["Payload", "gezien in package.json"]] as [string, string][]) : []),
  ];
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 rounded-(--radius-md) bg-surface px-3 py-2.5">
      {rows.map(([a, b]) => (
        <li key={a} className="flex items-center gap-2">
          <span className="text-live-fg">{check}</span>
          <span>{a}</span>
          <span className="ml-auto text-fg-2">{b}</span>
        </li>
      ))}
    </ul>
  );
}

const initials: Record<McpClientId, string> = { claude: "CC", codex: "CX", cursor: "CU" };

// The MCP page's client list and profile switch (shared useMcp), laid out as on board Onboarding 3.
function ToolsStep() {
  const { load, setLoad, fetch, busy, failed, act } = useMcp();
  const mcp = load.state === "ready" ? load.mcp : undefined;
  const connected = mcp?.clients.filter((c) => c.state === "connected").length ?? 0;
  return (
    <Card title="AI-tools koppelen" text="Rigora zet de MCP-server in de config van elke tool die je koppelt.">
      {load.state === "loading" ? (
        <PanelSkeleton />
      ) : !mcp ? (
        <div className="flex items-center gap-3">
          <span role="alert" className="text-error-fg">
            {load.state === "error" ? load.message : "MCP-instellingen konden niet worden gelezen"}
          </span>
          <Button className="ml-auto" onPress={() => (setLoad({ state: "loading" }), fetch())}>
            Opnieuw
          </Button>
        </div>
      ) : (
        <>
          <ul className="m-0 list-none p-0">
            {mcp.clients.map((c) => (
              <li key={c.id} className="flex min-h-12 items-center gap-3 border-t border-line py-1.5 first:border-t-0">
                <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-[9px] bg-surface-hover text-(length:--text-sm) font-semibold text-fg-2 ${c.state === "missing" ? "opacity-50" : ""}`}>
                  {initials[c.id]}
                </span>
                <span className={`min-w-0 flex-1 font-semibold ${c.state === "missing" ? "text-fg-2" : ""}`}>{c.name}</span>
                {c.state === "connected" ? <Badge tone="live">Verbonden</Badge> : <Badge>{c.state === "missing" ? "Niet gevonden" : "Gevonden"}</Badge>}
                <span className="w-[104px] text-right">
                  {c.state === "off" && (
                    <Button variant="primary" isDisabled={busy === c.id} onPress={() => act(c.id, "mcp.connect", { client: c.id })}>
                      {busy === c.id ? "Verbinden…" : "Verbinden"}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {failed && (
            <div role="alert" className="text-error-fg">
              {failed}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <span className="font-medium">Profiel</span>
            <Segmented<McpProfile> label="Profiel" value={mcp.profile} onChange={(profile) => act("profile", "mcp.set", { profile })} options={(["design", "build", "ship"] as const).map((id) => ({ id, label: profileLabel[id] }))} />
            <span className="ml-auto text-fg-2">{connected === 1 ? "1 tool gekoppeld" : `${connected} tools gekoppeld`}</span>
          </div>
        </>
      )}
    </Card>
  );
}

// The index status the app already gets (index.changed); the indexer reports no percentage, so the bar is busy or full.
function IndexStep({ state, index }: { state: State; index?: IndexStatus }) {
  const project = state.status === "ready" ? state.project : undefined;
  const ready = index?.state === "ready" ? index.summary : undefined;
  const rows: { name: string; meta: string; done: boolean; running: boolean }[] = [
    { name: "Bestanden lezen", meta: ready ? `${ready.files.toLocaleString("nl-NL")} bestanden` : project ? "bezig" : "wacht", done: !!ready, running: !ready && !!project },
    { name: "Routes en componenten", meta: ready ? `${ready.routes} routes · ${ready.components} componenten` : "wacht", done: !!ready, running: false },
    ...(project?.payload ? [{ name: "Payload-collections", meta: ready ? `${ready.collections} collections` : "wacht", done: !!ready, running: false }] : []),
  ];
  return (
    <Card title="Project indexeren" text="Rigora leest je code één keer helemaal. Daarna houdt hij alleen wijzigingen bij.">
      {index?.state === "error" || state.status === "error" ? (
        <div role="alert" className="text-error-fg">
          {index?.state === "error" ? index.message : state.status === "error" ? state.message : ""}
        </div>
      ) : (
        <div>
          <div className="mb-2 flex justify-between">
            <span className="font-medium">{ready ? "Klaar" : "Bezig…"}</span>
            <span className="text-fg-2 tabular-nums">{ready ? `${ready.files.toLocaleString("nl-NL")} bestanden` : ""}</span>
          </div>
          <div role="progressbar" aria-label="Indexeren" aria-valuetext={ready ? "Klaar" : "Bezig"} className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
            <div className={`h-full rounded-full bg-fg ${ready ? "w-full" : "w-1/3 animate-pulse"}`} />
          </div>
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`grid size-[18px] shrink-0 place-items-center rounded-full ${r.done ? "bg-fg text-bg" : r.running ? "animate-pulse shadow-[inset_0_0_0_2px_var(--text)]" : "shadow-[inset_0_0_0_1.5px_var(--line)]"}`}
            >
              {r.done && check}
            </span>
            <span className={r.done || r.running ? "font-medium" : "text-fg-3"}>{r.name}</span>
            <span className="ml-auto text-fg-2">{r.meta}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
