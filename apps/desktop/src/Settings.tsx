import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, TopBar } from "@rigora/ui";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { type FormEvent, useEffect, useState } from "react";
import { openUrl } from "./editor.ts";
import { KEY_SERVICES, readKey, type KeyId, type KeyService } from "./keys.ts";
import { NotificationSettings } from "./NotificationSettings.tsx";
import { call } from "./sidecar.ts";

// Board Instellingen: Koppelingen (plan 0027), the user's own API keys per computer in the OS keychain, and Over.
// Account, team and e-mail notifications are not in this repository; the computer's own notifications are (plan 0036).

type Load = { state: "loading" } | { state: "ready"; set: Record<string, boolean> } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)); // invoke rejects with a string
const REPO = "https://github.com/Carstenhanekamp/rigora";
const SECTIONS = [
  { id: "keys", label: "Koppelingen", icon: <path d="M7.5 3v4M12.5 3v4M5.5 7h9v3a4.5 4.5 0 0 1-9 0zM10 14.5v3" /> },
  { id: "notifications", label: "Meldingen", icon: <path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5H4zM8.5 17.5h3" /> },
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
type SectionId = (typeof SECTIONS)[number]["id"];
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

export function SettingsPage() {
  const [section, setSection] = useState<SectionId>("keys");
  const current = SECTIONS.find((s) => s.id === section)!;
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
        <div className="flex max-w-[720px] min-w-0 flex-1 flex-col">{section === "keys" ? <Keys /> : section === "notifications" ? <NotificationSettings /> : <About />}</div>
      </div>
    </>
  );
}

function About() {
  const [version, setVersion] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => void getVersion().then(setVersion, () => setVersion("onbekend")), []);
  const open = (url: string) => void openUrl(url).catch((e) => setProblem(message(e)));
  const row = "flex min-h-12 items-center gap-3 border-t border-line py-1.5";
  return (
    <section className={`${card} px-4 pb-1`}>
      <h2 className="m-0 pt-3 pb-1 text-(length:--text-ui) font-semibold">Rigora</h2>
      <div className={row}>
        <span className="flex-1 font-medium">Versie</span>
        <span className="text-fg-2 tabular-nums">{version ?? "…"}</span>
      </div>
      <div className={row}>
        <span className="flex-1 font-medium">Licentie</span>
        <span className="text-fg-2">AGPL-3.0</span>
      </div>
      <div className={row}>
        <span className="flex-1 font-medium">Broncode</span>
        <Button variant="ghost" onPress={() => open(REPO)}>
          <span className="font-(family-name:--font-mono)">github.com/Carstenhanekamp/rigora</span>
        </Button>
      </div>
      <div className={row}>
        <span className="flex-1 font-medium">Problemen melden</span>
        <Button onPress={() => open(`${REPO}/issues/new`)}>Issue openen</Button>
      </div>
      {problem && (
        <div role="alert" className="pb-2 text-(length:--text-sm) text-error-fg">
          {problem}
        </div>
      )}
    </section>
  );
}

function Keys() {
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
            </section>
          ))}
        </div>
      )}
      <KeyDialog service={editing} onClose={() => setEditing(undefined)} onSaved={(id) => (mark(id, true), setEditing(undefined))} />
    </>
  );
}
