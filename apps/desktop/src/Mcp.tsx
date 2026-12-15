import type { McpClient, McpOverview, McpProfile, Project } from "@rigora/protocol";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, Switch, TopBar } from "@rigora/ui";
import { useEffect, useState } from "react";
import { loadSettings } from "./appSettings.ts";
import { ago } from "./Git.tsx";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; mcp: McpOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
export const profileLabel: Record<McpProfile, string> = { design: "Ontwerpen", build: "Bouwen", ship: "Uitrollen" };
const clientLine = (c: McpClient) =>
  c.state === "missing" ? "Niet gevonden" : c.state === "off" ? "Niet verbonden" : c.lastCall ? `Laatste aanroep ${ago(c.lastCall)}` : "Nog geen aanroep";

// The MCP overview of the open project and the actions on it; shared by this page and the onboarding (plan 0039).
export function useMcp() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<string>();

  const fetch = () => call<McpOverview | null>("mcp.get").then((mcp) => mcp && setLoad({ state: "ready", mcp }), (e) => setLoad({ state: "error", message: (e as Error).message }));
  useEffect(() => void fetch(), []);

  // Every change answers with the new overview; a failure shows under the top bar's buttons.
  // mcp.set answers with the profile and tools only; the rest of the overview stays.
  const act = async (key: string, method: string, params: object) => {
    setBusy(key);
    setFailed(undefined);
    await call<Partial<McpOverview>>(method, params)
      .then((part) => setLoad((l) => (l.state === "ready" ? { state: "ready", mcp: { ...l.mcp, ...part } } : l)), (e) => setFailed((e as Error).message))
      .finally(() => setBusy(undefined));
  };
  return { load, setLoad, fetch, busy, failed, act };
}

// MCP board (Koppelingen): which tools an AI tool gets in this project, and which AI tools are connected.
export function McpPage({ project, onNavigate }: { project: Project; onNavigate: (page: string) => void }) {
  const { load, setLoad, fetch, busy, failed, act } = useMcp();
  const [other, setOther] = useState(false);

  const mcp = load.state === "ready" ? load.mcp : undefined;
  const active = mcp?.tools.filter((t) => t.active).length ?? 0;

  return (
    <>
      <TopBar crumbs={[project.name, "MCP en AI-tools"]} detail={mcp && `lokale MCP-server · stdio · profiel ${profileLabel[mcp.profile]} · ${active} van max. ${mcp.advisedMax} tools actief`}>
        {mcp && (
          <Button onPress={() => setOther(true)}>Andere AI-tool</Button>
        )}
      </TopBar>
      {other && mcp && <OtherTool config={mcp.config} onClose={() => setOther(false)} />}
      {load.state === "loading" ? (
        <Panel title="MCP en AI-tools">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !mcp ? (
        <Panel title="MCP en AI-tools">
          <PanelState error title="MCP-instellingen konden niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {failed && (
              <div role="alert" className="text-(length:--text-sm) text-error-fg">
                {failed}
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
              {mcp.clients.map((c) => (
                <section key={c.id} className={`${card} px-4 py-3.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="m-0 text-(length:--text-ui) font-semibold">{c.name}</h2>
                    {c.state === "connected" ? (
                      <Badge tone="live">Verbonden</Badge>
                    ) : c.state === "off" ? (
                      <Button isDisabled={busy === c.id} onPress={() => act(c.id, "mcp.connect", { client: c.id, profile: loadSettings().profile })}>
                        {busy === c.id ? "Verbinden…" : "Verbinden"}
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-1.5 text-fg-2">{clientLine(c)}</div>
                  {c.signedIn === false && (
                    // Naar Claude starts Claude Code itself, which needs its own login (plan 0033); separate from the MCP connection.
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2.5">
                      <span className="text-error-fg">Niet ingelogd</span>
                      <Button isDisabled={busy === "login"} onPress={() => act("login", "mcp.login", {})}>
                        {busy === "login" ? "Wacht op browser…" : "Inloggen"}
                      </Button>
                    </div>
                  )}
                </section>
              ))}
            </div>

            <section className={`${card} overflow-x-auto`}>
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 pt-3 pb-1.5">
                <h2 className="m-0 text-(length:--text-ui) font-semibold">Tools</h2>
                <Segmented
                  label="Profiel"
                  value={mcp.profile}
                  onChange={(profile) => act("profile", "mcp.set", { profile })}
                  options={(["design", "build", "ship"] as const).map((id) => ({ id, label: profileLabel[id] }))}
                />
              </div>
              <table className="w-full min-w-[620px] border-collapse text-left">
                <thead>
                  <tr className="text-(length:--text-sm) text-fg-2">
                    <th scope="col" className="w-[38%] px-4 py-2 font-medium">Tool</th>
                    <th scope="col" className="w-[22%] px-4 py-2 font-medium">Module</th>
                    <th scope="col" className="w-[26%] px-4 py-2 font-medium">Antwoord</th>
                    <th scope="col" className="w-[14%] px-4 py-2 font-medium">Actief</th>
                  </tr>
                </thead>
                <tbody>
                  {mcp.tools.map((t) => (
                    <tr key={t.name} className="border-t border-line">
                      <th scope="row" className={`px-4 py-2 font-medium ${mono} ${t.active ? "" : "text-fg-2"}`}>
                        {t.name}
                      </th>
                      <td className={`px-4 py-2 ${t.active ? "" : "text-fg-2"}`}>{t.module}</td>
                      <td className="px-4 py-2 text-fg-2">{t.answer}</td>
                      <td className="px-4 py-2">
                        <Switch label={`${t.name} actief`} isSelected={t.active} isDisabled={busy !== undefined} onChange={(on) => act(t.name, "mcp.set", { tool: t.name, on })} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          <aside className="flex max-w-[340px] min-w-0 flex-[1_1_280px] flex-col gap-3">
            <section className={`${card} p-4`}>
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Contextbudget</h2>
              <div className="mt-3 flex justify-between">
                <span>Actieve tools</span>
                <span className="font-semibold tabular-nums">
                  {active} / {mcp.advisedMax}
                </span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-full bg-surface-hover">
                <div className="h-1.5 rounded-full bg-accent-6" style={{ width: `${Math.min(100, (active / mcp.advisedMax) * 100)}%` }} />
              </div>
            </section>
            <section className={`${card} p-4`}>
              <h2 className="m-0 mb-2 text-(length:--text-ui) font-semibold">Diensten</h2>
              {mcp.services.map((s) => (
                <div key={s.id} className="flex min-h-(--size-button) items-center justify-between gap-2 py-1">
                  <span>{s.name}</span>
                  {s.state === "ok" ? (
                    <span className="text-live-fg">{s.id === "github" ? "Gekoppeld" : "In gebruik"}</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      {s.state === "error" && <span className="text-error-fg">Fout · {s.reason}</span>}
                      {/* Hosts are connected and fixed on Hosting (Nieuw doel, Wijzigen); no second form here. */}
                      {s.id !== "github" && (
                        <Button aria-label={s.id === "none" && s.state === "off" ? "Host koppelen" : `${s.name} ${s.state === "error" ? "oplossen" : "koppelen"}`} onPress={() => onNavigate("hosting")}>
                          {s.state === "error" ? "Oplossen" : "Koppelen"}
                        </Button>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </section>
          </aside>
        </div>
      )}
    </>
  );
}

// For an AI tool without a Verbinden button: the server entry to paste into its own MCP settings.
function OtherTool({ config, onClose }: { config: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Andere AI-tool verbinden" isOpen onClose={onClose}>
      <p className="mt-2 mb-0 text-fg-2">
        Zet dit in de MCP-instellingen van de AI-tool, onder <span className={mono}>mcpServers</span>. In Claude Desktop is dat Instellingen › Developer › Edit Config; herstart de tool daarna.
      </p>
      <pre className={`${mono} mt-3 max-h-64 overflow-auto rounded-(--radius-sm) border border-line bg-surface p-3 text-(length:--text-sm) select-all`}>{config}</pre>
      <div className="mt-5 flex justify-end gap-2">
        <Button onPress={onClose}>Sluiten</Button>
        <Button variant="primary" onPress={() => navigator.clipboard.writeText(config).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
          {copied ? "Gekopieerd" : "Kopiëren"}
        </Button>
      </div>
    </Dialog>
  );
}
