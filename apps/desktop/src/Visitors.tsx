import type { AnalyticsScript, Project, VisitorCount, VisitorsOverview, VisitorStats } from "@rigora/protocol";
import { Badge, Button, ErrorLine, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { openUrl } from "./editor.ts";
import { call } from "./sidecar.ts";
import { isOffline, staleText } from "./states.ts";

type Load = { state: "loading" } | { state: "ready"; data: VisitorsOverview; keyMissing: boolean } | { state: "error"; message: string };
type Period = "7" | "30" | "90";

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const field = `h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4`;
const PERIODS: { id: Period; label: string }[] = [
  { id: "7", label: "7 dagen" },
  { id: "30", label: "30 dagen" },
  { id: "90", label: "90 dagen" },
];
const providerLabel: Record<AnalyticsScript["provider"], string> = { rybbit: "Rybbit", plausible: "Plausible", umami: "Umami", google: "Google Analytics", vercel: "Vercel Analytics", posthog: "PostHog", fathom: "Fathom", matomo: "Matomo" };
const keyName = (url: string) => `rybbit:${url}`; // the same name as keyName in @rigora/adapters
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)); // invoke rejects with a string
const n = (v: number) => Math.round(v).toLocaleString("nl-NL");
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// Verouderd: the last numbers per Rybbit site and period in this session, shown with their time when Rybbit fails.
const lastStats = new Map<string, { stats: VisitorStats; at: number }>();
const statsKey = (c: NonNullable<VisitorsOverview["config"]>, days: number) => `${c.url}|${c.site}|${days}`;
const remember = (o: VisitorsOverview) => (o.stats && o.config && lastStats.set(statsKey(o.config, o.stats.days), { stats: o.stats, at: Date.now() }), o);

function emptyText(scripts: AnalyticsScript[]): string {
  const rybbit = scripts.find((s) => s.provider === "rybbit");
  if (rybbit) return `Rybbit staat in ${rybbit.file}. Koppel je eigen Rybbit met een API-sleutel om de cijfers hier te zien.`;
  if (scripts[0]) return `Je project gebruikt ${providerLabel[scripts[0].provider]} (${scripts[0].file}). Rigora leest nu alleen Rybbit: open source en ook op je eigen server.`;
  return "Geen analytics-script gevonden in de code. Rigora leest Rybbit: open source en ook op je eigen server.";
}

// Visitors per day as bars; the numbers are in a hidden table for screen readers.
function DayChart({ stats }: { stats: VisitorStats }) {
  const W = 640;
  const H = 150;
  const max = Math.max(4, ...stats.perDay.map((d) => d.visitors));
  const step = W / stats.perDay.length;
  const fmt = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
  const mid = stats.perDay[Math.floor(stats.perDay.length / 2)];
  return (
    <div className="mt-3">
      <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-36 w-full">
        {stats.perDay.map((d, i) => (
          <rect key={d.day} x={i * step + step * 0.15} width={step * 0.7} y={H - (d.visitors / max) * H} height={(d.visitors / max) * H} rx={2} fill="var(--color-fg)">
            <title>{`${fmt(d.day)}: ${n(d.visitors)} bezoekers, ${n(d.pageviews)} paginaweergaven`}</title>
          </rect>
        ))}
      </svg>
      <table className="sr-only">
        <caption>Bezoekers per dag</caption>
        <thead>
          <tr>
            <th scope="col">Dag</th>
            <th scope="col">Bezoekers</th>
            <th scope="col">Paginaweergaven</th>
          </tr>
        </thead>
        <tbody>
          {stats.perDay.map((d) => (
            <tr key={d.day}>
              <th scope="row">{fmt(d.day)}</th>
              <td>{d.visitors}</td>
              <td>{d.pageviews}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-between pt-1.5 text-(length:--text-xs) text-fg-3">
        <span>{fmt(stats.perDay[0].day)}</span>
        <span>{fmt(mid.day)}</span>
        <span>{fmt(stats.perDay[stats.perDay.length - 1].day)}</span>
      </div>
    </div>
  );
}

function CountTable({ title, head, rows, isPath, days }: { title: string; head: string; rows: VisitorCount[]; isPath?: boolean; days: number }) {
  return (
    <section className={`${card} overflow-hidden`}>
      <h2 className="m-0 px-3.5 pt-3.5 pb-1 text-(length:--text-ui) font-semibold">{title}</h2>
      {rows.length ? (
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-(length:--text-sm) text-fg-2">
              <th scope="col" className="px-3.5 py-2 text-left font-medium">
                {head}
              </th>
              <th scope="col" className="px-3.5 py-2 text-right font-medium">
                {days} dagen
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.value} className="border-t border-line">
                <th scope="row" className={`max-w-0 truncate px-3.5 py-2 text-left font-medium ${r.value ? `${mono} text-(length:--text-sm)` : ""}`} title={r.value}>
                  {r.value || (isPath ? "/" : "Direct")}
                </th>
                <td className="px-3.5 py-2 text-right tabular-nums">{n(r.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="m-0 px-3.5 pb-3.5 text-(length:--text-sm) text-fg-2">Nog geen bezoeken in deze periode.</p>
      )}
    </section>
  );
}

// Board Bezoekers (5.3), view Kerncijfers: numbers from the user's own Rybbit, the key from the OS keychain.
export function VisitorsPage({ project }: { project: Project }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [period, setPeriod] = useState<Period>("7");
  const [form, setForm] = useState({ url: "", site: "", key: "" });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [retrying, setRetrying] = useState(false);

  const request = useRef(0); // a period switch while a slower answer is on its way: only the newest counts
  const refresh = async (days = period) => {
    const mine = ++request.current;
    const show = (next: Load) => mine === request.current && setLoad(next);
    try {
      const base = await call<VisitorsOverview | null>("visitors.get");
      if (!base) return show({ state: "error", message: "Geen project geopend." });
      const rybbit = base.scripts.find((s) => s.provider === "rybbit");
      setForm((f) => ({ url: f.url || base.config?.url || rybbit?.url || "", site: f.site || base.config?.site || rybbit?.site || "", key: "" }));
      // A keychain that cannot be read counts as a missing key: the form and Ontkoppelen stay reachable.
      const key = base.config ? await invoke<string | null>("secret_get", { name: keyName(base.config.url) }).catch((e) => (mine === request.current && setProblem(message(e)), null)) : null;
      show({ state: "ready", data: key ? remember(await call<VisitorsOverview>("visitors.get", { key, days: Number(days) })) : base, keyMissing: !!base.config && !key });
    } catch (e) {
      show({ state: "error", message: message(e) });
    }
  };
  useEffect(() => void refresh(), []);

  const connect = async (ev: FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      // The sidecar checks the key with Rybbit first; only an accepted key goes in the keychain.
      const data = await call<VisitorsOverview>("visitors.connect", { url: form.url, site: form.site, key: form.key, days: Number(period) });
      await invoke("secret_set", { name: keyName(data.config!.url), value: form.key.trim() });
      const old = load.state === "ready" ? load.data.config?.url : undefined;
      if (old && old !== data.config!.url) await invoke("secret_delete", { name: keyName(old) }).catch(() => {}); // the new key is saved; a leftover is harmless
      setForm((f) => ({ ...f, key: "" }));
      setEditing(false);
      setLoad({ state: "ready", data: remember(data), keyMissing: false });
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async (url: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      setLoad({ state: "ready", data: await call<VisitorsOverview>("visitors.disconnect"), keyMissing: false });
      await invoke("secret_delete", { name: keyName(url) }).catch((e) => setProblem(`Ontkoppeld, maar de sleutel kon niet uit de sleutelhanger: ${message(e)}`));
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };

  const d = load.state === "ready" ? load.data : undefined;
  const rybbitScript = d?.scripts.find((s) => s.provider === "rybbit");
  // Rybbit failed: the last numbers of this period stay, with their time in the top bar (Verouderd).
  const kept = d?.error && d.config && !d.stats ? lastStats.get(statsKey(d.config, Number(period))) : undefined;
  const s = d?.stats ?? kept?.stats;
  const retry = () => (setRetrying(true), void refresh().finally(() => setRetrying(false)));
  const formShown = !d?.config || (load.state === "ready" && load.keyMissing) || editing;

  const connectForm = (
    <form onSubmit={connect} className={`${card} flex flex-col gap-2.5 px-4 py-3.5`}>
      <h2 className="m-0 text-(length:--text-ui) font-semibold">Rybbit koppelen</h2>
      {(
        [
          ["url", "Adres", "https://app.rybbit.io", "url"],
          ["site", "Site-ID", "1", "text"],
          ["key", "API-sleutel", "", "password"],
        ] as const
      ).map(([id, label, placeholder, type]) => (
        <div key={id} className="flex flex-wrap items-center gap-2">
          <label htmlFor={`rybbit-${id}`} className="w-24 font-medium">
            {label}
          </label>
          <input
            id={`rybbit-${id}`}
            type={type}
            required
            value={form[id]}
            onChange={(e) => setForm({ ...form, [id]: e.target.value })}
            placeholder={placeholder}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            className={`${field} ${id === "url" ? mono : ""}`}
          />
        </div>
      ))}
      {problem && <ErrorLine>{problem}</ErrorLine>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" isDisabled={busy}>
          {busy ? "Koppelen…" : "Koppelen"}
        </Button>
        {editing && <Button onPress={() => (setEditing(false), setProblem(undefined))}>Annuleren</Button>}
      </div>
    </form>
  );

  const connection = d?.config && (
    <section className={`${card} px-4 py-3.5`}>
      <h2 className="m-0 text-(length:--text-ui) font-semibold">Koppeling</h2>
      <div className="flex items-center justify-between gap-2 border-b border-line py-2">
        <span>Trackingscript</span>
        {rybbitScript ? <Badge tone="live">Geplaatst</Badge> : <Badge tone="warning">Niet gevonden</Badge>}
      </div>
      <div className="flex items-center justify-between gap-2 py-2">
        <span>Rybbit</span>
        <span className={`truncate text-(length:--text-sm) text-fg-2 ${mono}`} title={d.config.url}>
          {hostOf(d.config.url)} · {d.config.site}
        </span>
      </div>
      {problem && !formShown && <ErrorLine className="pb-2">{problem}</ErrorLine>}
      <div className="mt-1 flex flex-wrap gap-2">
        <Button onPress={() => void openUrl(`${d.config!.url}/${encodeURIComponent(d.config!.site)}`).catch((e) => setProblem(message(e)))}>Open in Rybbit</Button>
        {!formShown && <Button onPress={() => (setEditing(true), setProblem(undefined))}>Sleutel wijzigen</Button>}
        <Button isDisabled={busy} onPress={() => void disconnect(d.config!.url)}>
          Ontkoppelen
        </Button>
      </div>
    </section>
  );

  return (
    <>
      <TopBar crumbs={[project.name, "Bezoekers"]} detail={s && `Rybbit · ${kept ? staleText(d?.error, kept.at) : `laatste ${s.days} dagen`}`}>
        {(s || (load.state === "loading" && request.current > 1)) && <Segmented label="Periode" options={PERIODS} value={period} onChange={(p) => (setPeriod(p), setLoad({ state: "loading" }), void refresh(p))} />}
        {kept && (
          <Button isDisabled={retrying} onPress={retry}>
            {retrying ? "Laden…" : "Opnieuw"}
          </Button>
        )}
      </TopBar>
      {load.state === "loading" ? (
        <Panel title="Bezoekers">
          <PanelSkeleton slow="Wachten op Rybbit…" />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Bezoekers">
          <PanelState error title="Bezoekers konden niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), void refresh())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {!d.config || load.keyMissing ? (
              <>
                <Panel title="Bezoekers">
                  <PanelState title={d.config ? "API-sleutel ontbreekt" : "Nog niet gekoppeld"} text={d.config ? "De sleutel staat niet in de sleutelhanger van deze computer. Vul hem opnieuw in." : emptyText(d.scripts)} />
                </Panel>
                {connectForm}
              </>
            ) : editing ? (
              connectForm
            ) : !s ? (
              <Panel title="Bezoekers">
                <PanelState error title="Rybbit kon niet worden gelezen" text={d.error}>
                  <Button onPress={() => (setLoad({ state: "loading" }), void refresh())}>Opnieuw</Button>
                </PanelState>
              </Panel>
            ) : (
              <>
                {kept && !isOffline(d.error) && <ErrorLine>{d.error}</ErrorLine>}
                <section className={`${card} px-4 py-3.5`}>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
                    {(
                      [
                        ["Bezoekers", n(s.visitors)],
                        ["Paginaweergaven", n(s.pageviews)],
                        ["Sessies", n(s.sessions)],
                        ["Bouncepercentage", `${Math.round(s.bounceRate)}%`],
                        ["Bezoekduur", `${Math.floor(s.duration / 60)}m ${Math.round(s.duration % 60)}s`],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label}>
                        <div className="text-(length:--text-sm) text-fg-2">{label}</div>
                        <div className="text-2xl font-semibold tabular-nums">{value}</div>
                      </div>
                    ))}
                  </div>
                  <DayChart stats={s} />
                </section>
                <CountTable title="Bronnen" head="Bron" rows={s.sources} days={s.days} />
              </>
            )}
          </div>
          <aside className="flex max-w-[320px] min-w-0 flex-[1_1_280px] flex-col gap-3">
            {s && !editing && !load.keyMissing && <CountTable title="Pagina's" head="Pagina" rows={s.pages} isPath days={s.days} />}
            {connection}
          </aside>
        </div>
      )}
    </>
  );
}
