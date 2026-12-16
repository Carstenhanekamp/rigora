import { EFFORTS, MODELS, RESUME, type Resume, type RunOptions } from "@rigora/mcp/task-prompt";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, Switch, TopBar } from "@rigora/ui";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { openUrl } from "./editor.ts";
import { KEY_SERVICES, readKey, type KeyId, type KeyService } from "./keys.ts";
import { NotificationSettings } from "./NotificationSettings.tsx";
import { profileLabel } from "./Mcp.tsx";
import { applyAppearance, isAiLimit, loadSettings, MAX_AI_LIMIT, resolveMotion, saveSettings, type AppSettings, type Theme } from "./appSettings.ts";
import { SHORTCUTS, shortcutLabel } from "./shortcuts.ts";
import { call } from "./sidecar.ts";
import { tellRunOptions } from "./Tasks.tsx";

// Board Instellingen: Algemeen, Weergave and AI-tools (plan 0035, settings of this computer), Koppelingen
// (plan 0027, API keys in the OS keychain), Meldingen (plan 0036, the computer's own notifications; e-mail is not in this repository),
// Sneltoetsen and Over. Account and Server en team are not in this repository.
// shortcut: no Updates, open at login or tray: the app has no updater, autostart or tray plugin yet.

type Load = { state: "loading" } | { state: "ready"; set: Record<string, boolean> } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)); // invoke rejects with a string
export const REPO = "https://github.com/Carstenhanekamp/rigora";
// A new section is one entry here and one line in SettingsPage (Meldingen goes after Koppelingen).
const SECTIONS = [
  {
    id: "general",
    label: "Algemeen",
    icon: (
      <>
        <path d="M4 5.5h7M15 5.5h1M4 14.5h1M9 14.5h7" />
        <circle cx="13" cy="5.5" r="2" />
        <circle cx="7" cy="14.5" r="2" />
      </>
    ),
  },
  {
    id: "appearance",
    label: "Weergave",
    icon: (
      <>
        <path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z" />
        <circle cx="10" cy="10" r="2" />
      </>
    ),
  },
  { id: "ai", label: "AI-tools", icon: <path d="M7.5 3v4M12.5 3v4M5.5 7h9v3a4.5 4.5 0 0 1-9 0zM10 14.5v3" /> },
  {
    id: "keys",
    label: "Koppelingen",
    icon: (
      <>
        <circle cx="7" cy="12.5" r="3.5" />
        <path d="m9.5 10 6-6M13.5 6l2 2" />
      </>
    ),
  },
  { id: "notifications", label: "Meldingen", icon: <path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5H4zM8.5 17.5h3" /> },
  {
    id: "shortcuts",
    label: "Sneltoetsen",
    icon: (
      <>
        <rect x="2.5" y="5" width="15" height="10" rx="1.5" />
        <path d="M5.5 8h.01M8.5 8h.01M11.5 8h.01M14.5 8h.01M6.5 12h7" />
      </>
    ),
  },
  {
    id: "about",
    label: "Over",
    icon: (
      <>
        <circle cx="10" cy="10" r="7.5" />
        <path d="M10 9v4.5M10 6.5v.1" />
      </>
    ),
  },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];
const GROUPS = [
  { id: "findability", title: "Vindbaarheid" },
  { id: "ai", title: "AI-testvragen", detail: "Elke testvraag kost een klein bedrag op je eigen account" },
] as const;

// The steps, a link to the console and the key; the key is stored only after the service accepted it.
function KeyDialog({ service, onClose, onSaved }: { service?: KeyService; onClose: () => void; onSaved: (id: KeyId) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => void (service && (setKey(""), setProblem(undefined))), [service]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!service) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await call("keys.test", { service: service.id, key });
      await invoke("secret_set", { name: service.keychain, value: key.trim() });
      setKey("");
      onSaved(service.id);
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={service ? `${service.label} instellen` : ""} isOpen={!!service} isBusy={busy} onClose={() => (setKey(""), setProblem(undefined), onClose())}>
      {service && (
        <form onSubmit={save}>
          <div className="mt-1 flex items-center gap-2 text-(length:--text-sm) text-fg-2">
            <span className="min-w-0 flex-1">{service.purpose}</span>
            <Badge tone={service.paid ? "warning" : "neutral"}>{service.paid ? "Betaald" : "Gratis"}</Badge>
          </div>
          <ol className="m-0 mt-3 flex list-decimal flex-col gap-1.5 border-t border-line pt-3 pl-5">
            {service.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="mt-3">
            <Button onPress={() => void openUrl(service.console.url).catch((err) => setProblem(message(err)))}>Open {service.console.name}</Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
            <label htmlFor="api-key" className="w-24 font-medium">
              API-sleutel
            </label>
            <input
              id="api-key"
              type="password"
              required
              autoFocus
              value={key}
              disabled={busy}
              onChange={(e) => setKey(e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              className="h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 disabled:bg-surface"
            />
          </div>
          {problem && (
            <div role="alert" className="mt-2 text-(length:--text-sm) text-error-fg">
              {problem}
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button isDisabled={busy} onPress={onClose}>
              Annuleren
            </Button>
            <Button type="submit" variant="primary" isDisabled={busy || !key.trim()}>
              {busy ? "Testen…" : "Testen en opslaan"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

// Koppelingen first: Vindbaarheid and AI-testvragen send the user here to set a key.
// Menu bar (plan 0040): `section` is where to start (Help › Sneltoetsen); a new `version` means a setting changed outside (Thema).
export function SettingsPage({ onOpenMcp, section: start = "keys", version }: { onOpenMcp?: () => void; section?: SectionId; version?: number }) {
  const [section, setSection] = useState<SectionId>(start);
  const current = SECTIONS.find((s) => s.id === section)!;
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => setSettings(loadSettings()), [version]);
  const update = (change: Partial<AppSettings>) => {
    const next = { ...settings, ...change };
    saveSettings(next);
    setSettings(next);
    applyAppearance(next);
  };
  return (
    <>
      <TopBar crumbs={["Instellingen", current.label]} />
      <div className="flex min-h-0 flex-1 gap-6">
        <nav aria-label="Instellingen" className="flex w-[200px] shrink-0 flex-col gap-0.5">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === section ? "page" : undefined}
              onClick={() => setSection(s.id)}
              className={`flex h-[34px] items-center gap-2.5 rounded-(--radius-md) px-2.5 text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${s.id === section ? "bg-surface-hover text-fg" : "text-fg-2 hover:bg-surface hover:text-fg"}`}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                {s.icon}
              </svg>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="flex max-w-[720px] min-w-0 flex-1 flex-col gap-3">
          {section === "general" && <General settings={settings} update={update} />}
          {section === "appearance" && <Appearance settings={settings} update={update} />}
          {section === "ai" && <AiTools settings={settings} update={update} onOpenMcp={onOpenMcp} />}
          {section === "keys" && <Keys settings={settings} update={update} />}
          {section === "notifications" && <NotificationSettings />}
          {section === "shortcuts" && <Shortcuts />}
          {section === "about" && <About />}
        </div>
      </div>
    </>
  );
}

// A card of rows with a name, an optional muted line and a control (board Instellingen).
function Card({ title, problem, children }: { title: string; problem?: string; children: ReactNode }) {
  return (
    <section className={`${card} px-4 pb-1`}>
      <h2 className="m-0 pt-3 pb-1 text-(length:--text-ui) font-semibold">{title}</h2>
      {children}
      {problem && (
        <div role="alert" className="pb-2 text-(length:--text-sm) text-error-fg">
          {problem}
        </div>
      )}
    </section>
  );
}

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 border-t border-line py-1.5">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {detail && <span className="block text-(length:--text-sm) text-fg-2">{detail}</span>}
      </span>
      {children}
    </div>
  );
}

type SectionProps = { settings: AppSettings; update: (change: Partial<AppSettings>) => void };

function General({ settings, update }: SectionProps) {
  const [problem, setProblem] = useState<string>();
  const pick = async () => {
    setProblem(undefined);
    try {
      const dir = await openDialog({ directory: true, title: "Projectenmap kiezen", defaultPath: settings.projectsDir });
      if (typeof dir === "string") update({ projectsDir: dir });
    } catch (e) {
      setProblem(message(e));
    }
  };
  return (
    <Card title="Algemeen" problem={problem}>
      <Row label="Projectenmap" detail="Hier begint Project openen">
        <span title={settings.projectsDir} className={`max-w-[45%] min-w-0 truncate text-fg-2 ${settings.projectsDir ? "font-(family-name:--font-mono)" : ""}`}>
          {settings.projectsDir ?? "Niet gekozen"}
        </span>
        <Button onPress={() => void pick()}>Wijzigen</Button>
      </Row>
      <Row label="Laatste project openen bij starten">
        <Switch label="Laatste project openen bij starten" isSelected={settings.openLast} onChange={(openLast) => update({ openLast })} />
      </Row>
    </Card>
  );
}

const THEMES: { id: Theme; label: string }[] = [
  { id: "light", label: "Licht" },
  { id: "dark", label: "Donker" },
  { id: "system", label: "Systeem" },
];

function Appearance({ settings, update }: SectionProps) {
  const osReduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <Card title="Weergave">
      <Row label="Thema">
        <Segmented label="Thema" options={THEMES} value={settings.theme} onChange={(theme) => update({ theme })} />
      </Row>
      <Row label="Minder beweging" detail="Volgt standaard de instelling van je computer">
        <Switch label="Minder beweging" isSelected={resolveMotion(settings.reduceMotion, osReduce)} onChange={(reduceMotion) => update({ reduceMotion })} />
      </Row>
    </Card>
  );
}

const MODEL_LABEL: Record<RunOptions["model"], string> = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable" };
const EFFORT_LABEL: Record<RunOptions["effort"], string> = { low: "Laag", medium: "Middel", high: "Hoog", xhigh: "Extra hoog", max: "Maximaal" };
const RESUME_LABEL: Record<Resume, string> = { desktop: "Claude-app", cli: "Terminal", copy: "Alleen kopiëren" };

function AiTools(props: SectionProps & { onOpenMcp?: () => void }) {
  return (
    <>
      <ToClaude {...props} />
      <Mcp {...props} />
    </>
  );
}

// Naar Claude (plan 0048): what Rigora passes to Claude Code for the tasks it starts itself.
function ToClaude({ settings, update }: SectionProps) {
  const [problem, setProblem] = useState<string>();
  const set = (change: Partial<RunOptions>) => {
    update(change);
    tellRunOptions().then(() => setProblem(undefined), (e) => setProblem(message(e)));
  };
  return (
    <Card title="Naar Claude" problem={problem}>
      <Row label="Model" detail="Altijd de nieuwste versie">
        <select aria-label="Model" value={settings.model} onChange={(e) => set({ model: e.target.value as RunOptions["model"] })} className={select}>
          {MODELS.map((m) => (
            <option key={m} value={m}>
              {MODEL_LABEL[m]}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Denkkracht" detail="Hoger is grondiger, maar trager en duurder">
        <select aria-label="Denkkracht" value={settings.effort} onChange={(e) => set({ effort: e.target.value as RunOptions["effort"] })} className={select}>
          {EFFORTS.map((m) => (
            <option key={m} value={m}>
              {EFFORT_LABEL[m]}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Tweede review" detail="Een nieuwe Claude leest het werk na voordat de PR klaar is">
        <Switch label="Tweede review" isSelected={settings.review} onChange={(review) => set({ review })} />
      </Row>
      <Row label="Verder in Claude Code" detail="Waar de knop bij een taak heen gaat">
        <select aria-label="Verder in Claude Code" value={settings.resume} onChange={(e) => update({ resume: e.target.value as Resume })} className={select}>
          {RESUME.map((r) => (
            <option key={r} value={r}>
              {RESUME_LABEL[r]}
            </option>
          ))}
        </select>
      </Row>
    </Card>
  );
}

const select = "h-(--size-button) w-36 rounded-(--radius-sm) border border-line bg-bg px-2 text-(length:--text-ui)";

function Mcp({ settings, update, onOpenMcp }: SectionProps & { onOpenMcp?: () => void }) {
  return (
    <Card title="MCP-server">
      <Row label="Standaardprofiel" detail="Voor projecten zonder eigen profiel">
        <Segmented
          label="Standaardprofiel"
          options={(["design", "build", "ship"] as const).map((id) => ({ id, label: profileLabel[id] }))}
          value={settings.profile}
          onChange={(profile) => update({ profile })}
        />
      </Row>
      <Row label="Gekoppelde tools" detail={onOpenMcp ? "Claude Code, Codex en Cursor koppel je per project" : "Open eerst een project"}>
        <Button isDisabled={!onOpenMcp} onPress={() => onOpenMcp?.()}>
          Naar MCP en AI-tools
        </Button>
      </Row>
    </Card>
  );
}

function Shortcuts() {
  return (
    <Card title="Sneltoetsen">
      {SHORTCUTS.map((s) => (
        <Row key={s.id} label={s.label}>
          <kbd className="rounded-(--radius-sm) bg-tile px-2 py-0.5 font-sans text-(length:--text-sm) text-fg-2 shadow-[0_0_0_1px_var(--line)]">{shortcutLabel(s.id)}</kbd>
        </Row>
      ))}
    </Card>
  );
}

function About() {
  const [version, setVersion] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => void getVersion().then(setVersion, () => setVersion("onbekend")), []);
  const open = (url: string) => void openUrl(url).catch((e) => setProblem(message(e)));
  return (
    <Card title="Rigora" problem={problem}>
      <Row label="Versie">
        <span className="text-fg-2 tabular-nums">{version ?? "…"}</span>
      </Row>
      <Row label="Licentie">
        <span className="text-fg-2">AGPL-3.0</span>
      </Row>
      <Row label="Broncode">
        <Button variant="ghost" onPress={() => open(REPO)}>
          <span className="font-(family-name:--font-mono)">github.com/Carstenhanekamp/rigora</span>
        </Button>
      </Row>
      <Row label="Problemen melden">
        <Button onPress={() => open(`${REPO}/issues/new`)}>Issue openen</Button>
      </Row>
    </Card>
  );
}

// Maandlimiet (decision 0077): a valid number counts right away; leaving the field puts back the one that counts.
function AiLimit({ settings, update }: SectionProps) {
  const [text, setText] = useState(String(settings.aiLimit));
  const [used, setUsed] = useState<number>();
  useEffect(() => void call<number>("findability.aiused").then(setUsed, () => {}), []);
  return (
    <div className="flex items-center gap-3 border-t border-line px-4 py-2.5">
      <label htmlFor="ai-limit" className="min-w-0 flex-1">
        <span className="block font-medium">Maandlimiet</span>
        <span className="block text-(length:--text-sm) text-fg-2 tabular-nums">{used === undefined ? "Verzoeken per maand op deze computer" : `${used} van ${settings.aiLimit} verzoeken gebruikt deze maand`}</span>
      </label>
      <input
        id="ai-limit"
        type="number"
        min={0}
        max={MAX_AI_LIMIT}
        step={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = e.target.value === "" ? undefined : Number(e.target.value);
          if (isAiLimit(n)) update({ aiLimit: n });
        }}
        onBlur={() => setText(String(settings.aiLimit))}
        className="h-(--size-button) w-24 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-right text-(length:--text-ui) tabular-nums outline-none focus:ring-2 focus:ring-accent-4"
      />
    </div>
  );
}

function Keys(props: SectionProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [editing, setEditing] = useState<KeyService>();
  const [busy, setBusy] = useState<KeyId>();
  const [problem, setProblem] = useState<string>();

  // Only whether a key is there; the values are dropped right away.
  const refresh = async () => {
    try {
      const found = await Promise.all(KEY_SERVICES.map((s) => readKey(s.id).then((k) => [s.id, !!k] as const)));
      setLoad({ state: "ready", set: Object.fromEntries(found) });
    } catch (e) {
      setLoad({ state: "error", message: message(e) });
    }
  };
  useEffect(() => void refresh(), []);

  const mark = (id: KeyId, on: boolean) => setLoad((l) => (l.state === "ready" ? { state: "ready", set: { ...l.set, [id]: on } } : l));
  const remove = async (s: KeyService) => {
    setBusy(s.id);
    setProblem(undefined);
    try {
      await invoke("secret_delete", { name: s.keychain });
      mark(s.id, false);
    } catch (e) {
      setProblem(`${s.label}: ${message(e)}`);
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <>
      {load.state === "loading" ? (
        <Panel title="Koppelingen">
          <PanelSkeleton rows={6} />
        </Panel>
      ) : load.state === "error" ? (
        <Panel title="Koppelingen">
          <PanelState error title="De sleutelhanger kon niet worden gelezen" text={load.message}>
            <Button onPress={() => (setLoad({ state: "loading" }), void refresh())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {problem && (
            <div role="alert" className="px-1 text-(length:--text-sm) text-error-fg">
              {problem}
            </div>
          )}
          {GROUPS.map((g) => (
            <section key={g.id} className={`${card} overflow-hidden`}>
              <div className="flex h-10 items-center gap-2 border-b border-line px-4">
                <h2 className="m-0 text-(length:--text-ui) font-semibold">{g.title}</h2>
                {"detail" in g && <div className="ml-auto truncate text-(length:--text-sm) text-fg-2">{g.detail}</div>}
              </div>
              <ul className="m-0 list-none p-0">
                {KEY_SERVICES.filter((s) => s.group === g.id).map((s) => {
                  const on = load.set[s.id];
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line px-4 py-2.5 first:border-t-0">
                      <div className="min-w-0 flex-[1_1_220px]">
                        <div className="truncate font-medium">{s.label}</div>
                        <div className="truncate text-(length:--text-sm) text-fg-2">{s.purpose}</div>
                      </div>
                      <Badge tone={on ? "live" : "neutral"}>{on ? "Ingesteld" : "Niet ingesteld"}</Badge>
                      <div className="flex gap-2">
                        <Button isDisabled={busy === s.id} onPress={() => (setProblem(undefined), setEditing(s))}>
                          {on ? "Wijzigen" : "Instellen"}
                        </Button>
                        {on && (
                          <Button variant="ghost" isDisabled={busy === s.id} onPress={() => void remove(s)}>
                            Verwijderen
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {g.id === "ai" && <AiLimit {...props} />}
            </section>
          ))}
        </div>
      )}
      <KeyDialog service={editing} onClose={() => setEditing(undefined)} onSaved={(id) => (mark(id, true), setEditing(undefined))} />
    </>
  );
}
