import type { EnvKind, GitOverview, HostingEnv, HostingOverview, HostTarget, Project, ReadyItem } from "@rigora/protocol";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { type FormEvent, useEffect, useState } from "react";
import { openUrl } from "./editor.ts";
import { ago } from "./Git.tsx";
import { call } from "./sidecar.ts";
import { StagingWizard } from "./StagingWizard.tsx";

type Load = { state: "loading" } | { state: "ready"; data: HostingOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const field = `h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 ${mono}`;
const kindLabel: Record<EnvKind, string> = { production: "Productie", staging: "Staging", preview: "Previews" };
export const targetLabel: Record<HostTarget, string> = { vercel: "Vercel", amplify: "AWS Amplify", vps: "VPS", homeserver: "Homeserver", other: "Anders" };
// No URL.canParse: older WebKit on macOS lacks it.
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};
const failed = (e: HostingEnv) => e.deployment?.state === "failure" || e.deployment?.state === "error";
const busyDeploy = (e: HostingEnv) => ["pending", "queued", "in_progress"].includes(e.deployment?.state ?? "");

function status(e: HostingEnv): { tone: "live" | "error" | "warning" | "neutral"; text: string } {
  const open = e.ready.filter((r) => r.state === "error").length;
  if (failed(e)) return { tone: "error", text: "Mislukt" };
  if (busyDeploy(e)) return { tone: "neutral", text: "Bezig" };
  if (open) return { tone: "warning", text: open === 1 ? "1 punt" : `${open} punten` };
  if (e.kind === "preview") return { tone: "neutral", text: `${e.previews ?? 0} in 7 dagen` };
  return e.deployment?.state === "success" ? { tone: "live", text: "Live" } : { tone: "neutral", text: "Geen uitrol" };
}

function Mark({ state }: { state: ReadyItem["state"] }) {
  return (
    <span className="mt-0.5 flex-none">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="1.6" className={state === "ok" ? "stroke-live-fg" : state === "error" ? "stroke-error-fg" : "stroke-fg-3"}>
        {state === "ok" ? <path d="m3.5 8.5 3 3 6-7" /> : state === "error" ? <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" /> : <circle cx="8" cy="8" r="3" />}
      </svg>
      <span className="sr-only">{state === "ok" ? "in orde" : state === "error" ? "ontbreekt" : "niet gecontroleerd"}</span>
    </span>
  );
}

const promptFor = (project: string, e: HostingEnv) =>
  [
    `Maak ${project} klaar voor ${kindLabel[e.kind].toLowerCase()} op ${targetLabel[e.target]}. Dit ontbreekt nog:`,
    ...e.ready.filter((r) => r.state === "error").map((r) => `- ${r.label}: ${r.detail}`),
    "Volg de werkwijze (eigen branch, checks) en zet geen echte geheimen in de repo; .env.example krijgt alleen namen.",
  ].join("\n");

// Uitrollen naar staging: pick a branch; it is merged into the staging branch on GitHub and the host deploys that push.
function DeployDialog({ staging, onClose, onDone }: { staging?: string; onClose: () => void; onDone: () => void }) {
  const [branches, setBranches] = useState<string[]>();
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  useEffect(() => {
    if (!staging) return;
    setResult(undefined);
    call<GitOverview | null>("git.get").then(
      (git) => {
        const names = (git?.branches ?? []).filter((b) => b.name !== staging).map((b) => b.name);
        setBranches(names);
        setBranch(git?.branches.find((b) => b.current && b.name !== staging)?.name ?? names[0] ?? "");
      },
      (e) => (setBranches([]), setResult({ ok: false, text: (e as Error).message })),
    );
  }, [staging]);
  const deploy = async () => {
    setBusy(true);
    try {
      setResult({ ok: true, text: await call<string>("staging.deploy", { staging, branch }) });
      onDone();
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="Uitrollen naar staging" isOpen={staging !== undefined} isBusy={busy} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3">
        <label className="flex items-center gap-2">
          <span className="w-14 font-medium">Branch</span>
          <select
            value={branch}
            disabled={!branches || busy || result?.ok}
            onChange={(e) => setBranch(e.target.value)}
            className={`h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2 text-(length:--text-ui) ${mono}`}
          >
            {(branches ?? []).map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <p className="m-0 text-fg-2">
          Wordt samengevoegd in <span className={mono}>{staging}</span> op GitHub; de host rolt daarna uit.
        </p>
        {result && <p className={`m-0 ${result.ok ? "text-live-fg" : "text-error-fg"}`}>{result.text}</p>}
        <div className="flex justify-end gap-2">
          <Button onPress={onClose} isDisabled={busy}>
            {result?.ok ? "Sluiten" : "Annuleren"}
          </Button>
          {!result?.ok && (
            <Button variant="primary" isDisabled={busy || !branch} onPress={() => void deploy()}>
              {busy ? "Uitrollen…" : "Uitrollen"}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

// Board Hosting (4.5): environments with their host and last deploy, and readiness per environment.
// `requested`: Project › Uitrollen naar staging… in the menu bar (plan 0040). Called once the overview is there.
export function HostingPage({ project, requested }: { project: Project; requested?: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [selected, setSelected] = useState<EnvKind>();
  const [adding, setAdding] = useState<false | "new" | "edit">(false);
  const blank = { kind: "staging", target: "vercel", branch: "", url: "" } as const;
  const [form, setForm] = useState<{ kind: EnvKind; target: HostTarget; branch: string; url: string }>(blank);
  const [busy, setBusy] = useState<"add" | "remove">();
  const [problem, setProblem] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [deploying, setDeploying] = useState(false);

  const fetch = () =>
    call<HostingOverview | null>("hosting.get").then(
      (data) => setLoad(data ? { state: "ready", data } : { state: "error", message: "Geen project geopend." }),
      (e) => setLoad({ state: "error", message: (e as Error).message }),
    );
  useEffect(() => void fetch(), []);
  const act = async (kind: "add" | "remove", method: string, params: object) => {
    setBusy(kind);
    setProblem(undefined);
    try {
      setLoad({ state: "ready", data: await call<HostingOverview>(method, params) });
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    } finally {
      setBusy(undefined);
    }
  };
  const add = async (ev: FormEvent) => {
    ev.preventDefault();
    const environment = { kind: form.kind, target: form.target, ...(form.branch.trim() ? { branch: form.branch.trim() } : {}), ...(form.url.trim() ? { url: form.url.trim() } : {}) };
    if (await act("add", "hosting.add", { environment })) (setAdding(false), setSelected(form.kind));
  };

  const d = load.state === "ready" ? load.data : undefined;
  const current = d?.environments.find((e) => e.kind === selected) ?? d?.environments[0];
  const open = current?.ready.filter((r) => r.state === "error") ?? [];
  const stagingBranch = d?.environments.find((e) => e.kind === "staging")?.branch;
  useEffect(() => {
    // Runs when the request or the data arrives; requested() clears it in App first, so the action runs once.
    if (!requested || !d) return;
    requested();
    if (d.github.state === "ok" && stagingBranch) setDeploying(true); // no staging yet: the page shows Staging instellen
  }, [requested, d]);

  const addForm = (
    <form onSubmit={add} className={`${card} flex flex-col gap-2.5 px-4 py-3.5`}>
      <h2 className="m-0 text-(length:--text-ui) font-semibold">{adding === "edit" ? `${kindLabel[form.kind]} wijzigen` : "Nieuw doel"}</h2>
      <div className="flex flex-wrap gap-2">
        <Segmented label="Omgeving" value={form.kind} onChange={(kind) => setForm({ ...form, kind })} options={(["production", "staging", "preview"] as const).map((id) => ({ id, label: kindLabel[id] }))} />
        <Segmented label="Doel" value={form.target} onChange={(target) => setForm({ ...form, target })} options={(["vercel", "amplify", "vps", "homeserver"] as const).map((id) => ({ id, label: targetLabel[id] }))} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="env-branch" className="w-14 font-medium">
          Branch
        </label>
        <input id="env-branch" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder={form.kind === "production" ? "main" : form.kind === "staging" ? "staging" : ""} spellCheck={false} autoCapitalize="off" className={field} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="env-url" className="w-14 font-medium">
          Adres
        </label>
        <input id="env-url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://staging.voorbeeld.nl" spellCheck={false} autoCapitalize="off" className={field} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" isDisabled={busy !== undefined}>
          {adding === "edit" ? (busy === "add" ? "Opslaan…" : "Opslaan") : busy === "add" ? "Toevoegen…" : "Toevoegen"}
        </Button>
        <Button onPress={() => setAdding(false)}>Annuleren</Button>
      </div>
    </form>
  );

  return (
    <>
      <TopBar crumbs={[project.name, "Hosting"]} detail={d && (d.environments.length === 1 ? "1 omgeving" : `${d.environments.length} omgevingen`)}>
        {d?.github.state === "ok" && <Button onPress={() => setWizard(true)}>Staging instellen</Button>}
        {d?.github.state === "ok" && stagingBranch && (
          <Button variant="primary" onPress={() => setDeploying(true)}>
            Uitrollen naar staging
          </Button>
        )}
      </TopBar>
      <StagingWizard isOpen={wizard} onClose={() => setWizard(false)} onDone={() => void fetch()} />
      <DeployDialog staging={deploying ? stagingBranch : undefined} onClose={() => setDeploying(false)} onDone={() => void fetch()} />
      {load.state === "loading" ? (
        <Panel title="Hosting">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Hosting">
          <PanelState error title="Hosting kon niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : !current ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {problem && (
            <div role="alert" className="text-(length:--text-sm) text-error-fg">
              {problem}
            </div>
          )}
          {adding ? (
            addForm
          ) : (
            <Panel title="Hosting">
              <PanelState
                title="Nog geen omgeving"
                text={d.github.state === "off" ? `Rigora leest uitrollen uit GitHub, maar dat lukt nu niet: ${d.github.reason}. Voeg een doel toe om de readiness te zien.` : "Geen uitrollen gevonden op GitHub. Koppel je host (Vercel, Amplify) aan de repo, of voeg een doel toe."}
              >
                <Button variant="primary" onPress={() => (setForm(blank), setAdding("new"))}>
                  Nieuw doel
                </Button>
              </PanelState>
            </Panel>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {problem && (
              <div role="alert" className="text-(length:--text-sm) text-error-fg">
                {problem}
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
              {d.environments.map((e) => {
                const s = status(e);
                const on = e === current;
                return (
                  <button
                    key={e.kind}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelected(e.kind)}
                    className={`cursor-pointer rounded-(--radius-md) bg-bg px-4 py-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${on ? "shadow-[inset_0_0_0_1.5px_var(--color-fg)]" : "border border-line"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{kindLabel[e.kind]}</span>
                      <Badge tone={s.tone}>{s.text}</Badge>
                    </span>
                    <span className="mt-1.5 block font-medium">{targetLabel[e.target]}</span>
                    <span className="block truncate text-(length:--text-xs) text-fg-2">
                      {e.kind === "preview" ? "per pull request" : <span className={mono}>{[e.branch, e.deployment?.sha].filter(Boolean).join(" · ") || "geen branch"}</span>}
                    </span>
                  </button>
                );
              })}
              {!adding && (
                <button type="button" onClick={() => (setForm(blank), setAdding("new"))} className="cursor-pointer rounded-(--radius-md) border-[1.5px] border-dashed border-line px-4 py-3.5 text-left text-fg-2 outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent-4">
                  <span className="block font-semibold text-fg">+ Nieuw doel</span>
                  <span className="mt-1.5 block">Vercel · AWS Amplify · VPS · Homeserver</span>
                </button>
              )}
            </div>
            {adding && addForm}
            <section className={`${card} px-4 py-3.5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-(length:--text-ui) font-semibold">Klaar om uit te rollen? · {kindLabel[current.kind]}</h2>
                <span className="text-(length:--text-sm) text-fg-2">
                  {current.ready.length - open.length} van {current.ready.length} in orde
                </span>
              </div>
              <ul className="m-0 mt-1.5 list-none p-0">
                {current.ready.map((r) => (
                  <li key={r.id} className="flex items-start gap-2.5 border-b border-line py-2 last:border-0">
                    <Mark state={r.state} />
                    <div className="min-w-0 flex-1">
                      <div>{r.label}</div>
                      <div className="text-(length:--text-sm) text-fg-2">{r.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {open.length > 0 && (
                  <Button
                    variant="primary"
                    onPress={() =>
                      navigator.clipboard.writeText(promptFor(project.name, current)).then(
                        () => (setCopied(true), setTimeout(() => setCopied(false), 1500)),
                        () => setProblem("Kopiëren lukte niet."),
                      )
                    }
                  >
                    {copied ? "Gekopieerd" : "Maak taken voor Claude"}
                  </Button>
                )}
                {current.deployment?.logUrl && <Button onPress={() => void openUrl(current.deployment!.logUrl!).catch((e) => setProblem(String(e)))}>Logs</Button>}
                <Button
                  onPress={() => (
                    setForm({ kind: current.kind, target: current.target === "other" ? "vercel" : current.target, branch: current.configured ? (current.branch ?? "") : "", url: current.url ?? "" }), setAdding("edit")
                  )}
                >
                  Wijzigen
                </Button>
                {current.configured && (
                  <Button isDisabled={busy !== undefined} onPress={() => void act("remove", "hosting.remove", { kind: current.kind }).then((ok) => ok && setAdding(false))}>
                    {busy === "remove" ? "Verwijderen…" : "Verwijderen"}
                  </Button>
                )}
              </div>
            </section>
          </div>
          <aside className="flex max-w-[300px] min-w-0 flex-[1_1_260px] flex-col gap-3">
            <section className={`${card} p-4`}>
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Laatste uitrol · {kindLabel[current.kind].toLowerCase()}</h2>
              {current.deployment ? (
                <>
                  <div className="mt-1.5 text-(length:--text-sm) text-fg-2">
                    <span className={mono}>{current.deployment.sha}</span> · {ago(current.deployment.at)}
                    {current.deployment.url && (
                      <button
                        type="button"
                        title={current.deployment.url}
                        onClick={() => void openUrl(current.deployment!.url!).catch((e) => setProblem(String(e)))}
                        className={`block max-w-full cursor-pointer truncate text-left text-fg underline-offset-2 hover:underline ${mono}`}
                      >
                        {hostOf(current.deployment.url)}
                      </button>
                    )}
                  </div>
                  {current.deployment.log.length > 0 && (
                    <pre className={`m-0 mt-2 overflow-x-auto rounded-(--radius-sm) bg-surface p-2.5 text-(length:--text-xs) leading-relaxed whitespace-pre-wrap text-fg-2 ${mono}`}>
                      {current.deployment.log.map((l) => `${new Date(l.at).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })} ${l.state}${l.text ? ` · ${l.text}` : ""}`).join("\n")}
                    </pre>
                  )}
                </>
              ) : (
                <p className="m-0 mt-1.5 text-(length:--text-sm) text-fg-2">{d.github.state === "off" ? d.github.reason : "Geen uitrol gevonden op GitHub."}</p>
              )}
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
