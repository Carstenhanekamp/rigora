import type { CheckState, DomainCheck, DomainsOverview, Project } from "@rigora/protocol";
import { Badge, Button, ErrorLine, Panel, PanelSkeleton, PanelState, TopBar } from "@rigora/ui";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { openUrl } from "./editor.ts";
import { ago } from "./Git.tsx";
import { readNotices, saveNotices } from "./notifications.ts";
import { useBusy } from "./running.ts";
import { call } from "./sidecar.ts";
import { isOffline, staleText } from "./states.ts";

type Load = { state: "loading" } | { state: "ready"; domains: DomainsOverview } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const DAY = 86_400_000;
const STALE = DAY; // project document 2.8: checked daily
const daysTo = (at: number) => Math.floor((at - Date.now()) / DAY);
const daysText = (d: number) => (d === 1 ? "1 dag" : `${d} dagen`);
const tone: Record<CheckState, string> = { ok: "", warning: "text-warning-fg", error: "text-error-fg", none: "text-fg-2" };

export function Mark({ state, children }: { state: CheckState; children: ReactNode }) {
  if (state === "none") return <span className="text-fg-2">{children}</span>;
  const ok = state === "ok";
  return (
    <span className={`inline-flex items-center gap-1 ${ok ? "whitespace-nowrap" : tone[state]}`}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={ok ? "text-live-fg" : undefined}>
        {ok ? <path d="m3.5 8.5 3 3 6-7" /> : state === "warning" ? <path d="M8 4v5M8 11.5v.1" /> : <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />}
      </svg>
      <span className="sr-only">{ok ? "in orde:" : state === "warning" ? "let op:" : "fout:"}</span>
      {children}
    </span>
  );
}

type Note = { title: string; text?: string; state?: CheckState };
const dnsText = (c: DomainCheck) => (c.dns.state === "ok" ? `${c.dns.type} → ${c.dns.target ?? c.dns.values[0]}` : (c.dns.error ?? "–"));
const sslText = (c: DomainCheck) => (c.ssl.state === "none" ? "–" : c.ssl.error ?? (c.ssl.expires ? daysText(daysTo(c.ssl.expires)) : "–"));
const regText = (c: DomainCheck) => (c.registration.state === "none" && !c.registration.error ? "–" : c.registration.error ?? (c.registration.expires ? daysText(daysTo(c.registration.expires)) : "in orde"));

// Board Domeinen (4.6): per domain whether DNS, SSL, registration and mail are right. Only checks; never changes DNS.
export function DomainsPage({ project, onChange }: { project: Project; onChange: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [own, setBusy] = useState<"check" | "add" | "remove">();
  // A check from before the user came to this page: read its result, without starting a new one.
  const checking = useBusy("domains.check", (error) => void (own || setStale(error) || call<DomainsOverview | null>("domains.get").then((domains) => domains && setLoad({ state: "ready", domains }), () => {})));
  const busy = own ?? (checking ? "check" : undefined);
  const [failed, setFailed] = useState<string>();
  const [stale, setStale] = useState<string>(); // a check failed; the last results stay (Verouderd)
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const [selected, setSelected] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [notice, setNotice] = useState(() => readNotices().os && readNotices().domain);
  // The same switch as Instellingen › Meldingen (plan 0036); switching it on also switches on computer notifications.
  const toggleNotice = (on: boolean) => saveNotices(on ? { os: true, domain: true } : { domain: false }).then((s) => setNotice(s.os && s.domain), (e: Error) => setFailed(e.message));

  const act = async (kind: "check" | "add" | "remove", method: string, params?: object) => {
    setBusy(kind);
    setFailed(undefined);
    try {
      const domains = await call<DomainsOverview>(method, params);
      setLoad({ state: "ready", domains });
      setStale(undefined);
      onChange(); // the issue list and its badge
      return domains;
    } catch (e) {
      (kind === "check" ? setStale : setFailed)((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const fetch = async () => {
    try {
      const domains = await call<DomainsOverview | null>("domains.get");
      if (!domains) return;
      setLoad({ state: "ready", domains });
      const stale = domains.names.length > domains.checks.length || (domains.checkedAt !== undefined && Date.now() - domains.checkedAt > STALE);
      if (stale) act("check", "domains.check");
    } catch (e) {
      setLoad({ state: "error", message: (e as Error).message });
    }
  };
  useEffect(() => void fetch(), []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const domains = await act("add", "domains.add", { name: input });
    if (domains) (setInput(""), setAdding(false), setSelected(domains.names.at(-1)));
  };
  const copy = (key: string, text: string) =>
    navigator.clipboard.writeText(text).then(
      () => (setCopied(key), setTimeout(() => setCopied(undefined), 1500)),
      () => setFailed("Kopiëren lukte niet; selecteer de waarde en kopieer hem zelf."),
    );

  const d = load.state === "ready" ? load.domains : undefined;
  const checks = d?.checks ?? [];
  const name = d?.names.includes(selected ?? "") ? selected! : d?.names[0];
  const current = checks.find((c) => c.name === name);
  const detail = d && (d.names.length ? `${d.names.length === 1 ? "1 domein" : `${d.names.length} domeinen`}${stale ? ` · ${staleText(stale, d.checkedAt)}` : d.checkedAt ? ` · gecontroleerd ${ago(d.checkedAt)}` : ""}` : undefined);

  const addForm = (
    <form onSubmit={add} className={`${card} flex flex-wrap items-center gap-2 px-4 py-3`}>
      <label htmlFor="domain-input" className="font-medium">
        Domein
      </label>
      <input
        id="domain-input"
        autoFocus
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="voorbeeld.nl"
        spellCheck={false}
        autoCapitalize="off"
        className={`h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 ${mono}`}
      />
      <Button type="submit" variant="primary" isDisabled={!input.trim() || busy !== undefined}>
        {busy === "add" ? "Toevoegen…" : "Toevoegen"}
      </Button>
      <Button onPress={() => (setAdding(false), setInput(""))}>Annuleren</Button>
    </form>
  );

  const ssl = checks.filter((c) => c.ssl.expires && !c.ssl.error).sort((a, b) => a.ssl.expires! - b.ssl.expires!)[0];
  const reg = checks.filter((c) => c.registration.expires).sort((a, b) => a.registration.expires! - b.registration.expires!)[0];
  const mailBad = checks.find((c) => c.mail.state === "error" || c.mail.state === "warning");
  const withMail = checks.filter((c) => c.mail.state !== "none");
  const dnsOk = checks.filter((c) => c.dns.state === "ok").length;
  const tiles = [
    { label: "DNS", value: `${dnsOk} van ${checks.length}`, sub: "wijzen naar een doel", state: (dnsOk < checks.length ? "error" : "ok") as CheckState },
    ssl
      ? { label: "SSL", value: daysText(daysTo(ssl.ssl.expires!)), sub: "eerstvolgende verlenging", state: ssl.ssl.state }
      : { label: "SSL", value: "–", sub: "nog geen certificaat gelezen", state: "none" as CheckState },
    reg
      ? { label: "Registratie", value: daysText(daysTo(reg.registration.expires!)), sub: `${reg.name} verloopt`, state: reg.registration.state }
      : { label: "Registratie", value: "–", sub: "geen vervaldatum bekend", state: "none" as CheckState },
    mailBad
      ? {
          label: "Mail",
          value: mailBad.mail.error ? "Fout" : mailBad.mail.dmarc === false ? "DMARC mist" : mailBad.mail.spf === false ? "SPF mist" : "DKIM niet gevonden",
          sub: mailBad.name,
          state: mailBad.mail.state,
        }
      : { label: "Mail", value: withMail.length ? "In orde" : "–", sub: withMail.length ? "SPF, DKIM en DMARC" : "geen mail op deze domeinen", state: "ok" as CheckState },
  ];

  return (
    <>
      <TopBar crumbs={[project.name, "Domeinen"]} detail={detail}>
        {d && d.names.length > 0 && (
          <Button isDisabled={busy !== undefined} onPress={() => act("check", "domains.check")}>
            {busy === "check" ? "Controleren…" : stale ? "Opnieuw" : "Controleer nu"}
          </Button>
        )}
        {d && (
          <Button variant="primary" isDisabled={adding} onPress={() => setAdding(true)}>
            Domein toevoegen
          </Button>
        )}
      </TopBar>
      {load.state === "loading" ? (
        <Panel title="Domeinen">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Domeinen">
          <PanelState error title="Domeinen konden niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : !d.names.length ? (
        <div className="flex flex-col gap-3">
          {failed && <ErrorLine>{failed}</ErrorLine>}
          {adding ? (
            addForm
          ) : (
            <Panel title="Domeinen">
              <PanelState title="Nog geen domeinen" text="Voeg het domein van je site toe. Rigora controleert DNS, SSL, registratie en mail, en wijzigt zelf nooit iets.">
                <Button variant="primary" onPress={() => setAdding(true)}>
                  Domein toevoegen
                </Button>
              </PanelState>
            </Panel>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {failed && <ErrorLine>{failed}</ErrorLine>}
            {stale && !isOffline(stale) && <ErrorLine>{stale}</ErrorLine>}
            {adding && addForm}
            <div className="flex shrink-0 flex-wrap gap-px overflow-hidden *:min-w-0 *:flex-[1_1_170px] rounded-(--radius-md) border border-line bg-line">
              {tiles.map((t) => (
                <div key={t.label} className="bg-bg px-4 py-3">
                  <div className="text-(length:--text-sm) font-medium text-fg-2">{t.label}</div>
                  <div className={`mt-0.5 text-(length:--text-lg) font-semibold tabular-nums ${t.state === "ok" ? "" : tone[t.state]}`}>{t.value}</div>
                  <div className="truncate text-fg-2">{t.sub}</div>
                </div>
              ))}
            </div>
            <section className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[700px] border-collapse text-left">
                <thead>
                  <tr className="text-(length:--text-sm) text-fg-2">
                    <th scope="col" className="w-[26%] px-4 py-2 font-medium">Domein</th>
                    <th scope="col" className="w-[20%] px-4 py-2 font-medium">DNS</th>
                    <th scope="col" className="w-[14%] px-4 py-2 font-medium">SSL verloopt</th>
                    <th scope="col" className="w-[15%] px-4 py-2 font-medium">Registratie</th>
                    <th scope="col" className="w-[25%] px-4 py-2 font-medium">Mail</th>
                  </tr>
                </thead>
                <tbody>
                  {d.names.map((row) => {
                    const c = checks.find((x) => x.name === row);
                    const on = name === row;
                    return (
                      <tr key={row} className={`border-t border-line ${on ? "bg-surface-hover" : "hover:bg-surface"}`}>
                        <th scope="row" className={`px-4 py-2 text-(length:--text-sm) font-semibold ${mono}`}>
                          <button type="button" aria-pressed={on} onClick={() => setSelected(row)} className="w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                            {row}
                          </button>
                        </th>
                        {!c ? (
                          <td colSpan={4} className="px-4 py-2 text-fg-2">
                            {busy ? "Wordt gecontroleerd…" : "Nog niet gecontroleerd"}
                          </td>
                        ) : (
                          <>
                            <td className="px-4 py-2">
                              <Mark state={c.dns.state}>{dnsText(c)}</Mark>
                            </td>
                            <td className="px-4 py-2 tabular-nums">
                              <Mark state={c.ssl.state}>{sslText(c)}</Mark>
                            </td>
                            <td className="px-4 py-2 tabular-nums">
                              {c.registration.state === "warning" && c.registration.expires && !c.registration.error ? <Badge tone="warning">{regText(c)}</Badge> : <Mark state={c.registration.state}>{regText(c)}</Mark>}
                            </td>
                            <td className="px-4 py-2">
                              {c.mail.state === "none" ? (
                                <span className="text-fg-2">–</span>
                              ) : c.mail.error ? (
                                <Mark state="error">{c.mail.error}</Mark>
                              ) : (
                                <span className="inline-flex flex-wrap gap-x-2.5">
                                  <Mark state={c.mail.spf ? "ok" : "error"}>SPF</Mark>
                                  <Mark state={c.mail.dkim ? "ok" : "warning"}>DKIM</Mark>
                                  <Mark state={c.mail.dmarc ? "ok" : "error"}>DMARC</Mark>
                                </span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </div>

          {current && (
            <aside aria-label={current.name} className={`${card} flex max-w-[320px] min-w-0 flex-[1_1_280px] flex-col gap-3.5 p-4`}>
              <div>
                <div className="text-(length:--text-sm) font-medium text-fg-2">Domein</div>
                <h2 className={`m-0 mt-0.5 text-(length:--text-md) font-semibold break-all ${mono}`}>{current.name}</h2>
                <div className="text-fg-2">
                  {[current.registration.registrar && `registrar ${current.registration.registrar}`, current.provider && `DNS bij ${current.provider.name}`].filter(Boolean).join(" · ") || (current.name !== current.apex ? `onderdeel van ${current.apex}` : "")}
                </div>
              </div>
              {current.fixes.map((f) => {
                const key = `${current.name}:${f.title}`;
                const where = current.provider?.name ?? "je DNS-provider";
                return (
                  <div key={key} className="border-t border-line pt-3">
                    <div className="mb-1 font-semibold">{f.title}: voeg dit record toe bij {where}</div>
                    <dl className="m-0 grid grid-cols-[64px_1fr] overflow-hidden rounded-(--radius-sm) border border-line text-(length:--text-sm)">
                      {(["type", "naam", "waarde"] as const).map((label, i) => (
                        <div key={label} className="contents">
                          <dt className={`bg-surface px-2.5 py-1.5 font-(family-name:--font-sans) text-fg-2 ${i ? "border-t border-line" : ""}`}>{label}</dt>
                          <dd className={`m-0 px-2.5 py-1.5 break-all ${mono} ${i ? "border-t border-line" : ""}`}>{[f.record.type, f.record.name, f.record.value][i]}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button onPress={() => copy(key, f.record.value)}>{copied === key ? "Gekopieerd" : "Kopieer record"}</Button>
                      {current.provider?.url && <Button onPress={() => openUrl(current.provider!.url!).catch((e) => setFailed(String(e)))}>Open DNS bij {current.provider.name}</Button>}
                    </div>
                  </div>
                );
              })}
              {(
                [
                current.dns.state === "error" && { title: "DNS", text: current.dns.error },
                current.ssl.state !== "none" && {
                  title: current.ssl.error ? "SSL" : `SSL verloopt over ${daysText(daysTo(current.ssl.expires!))}`,
                  text: current.ssl.error ?? (current.ssl.issuer ? `uitgegeven door ${current.ssl.issuer}` : undefined),
                  state: current.ssl.state,
                },
                (current.registration.expires || current.registration.error) && {
                  title: current.registration.error ? "Registratie" : `Registratie verloopt over ${daysText(daysTo(current.registration.expires!))}`,
                  text: current.registration.error ?? new Date(current.registration.expires!).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" }),
                  state: current.registration.state,
                },
                current.mail.dkim === false && { title: "DKIM niet gevonden", text: "Niet onder de gangbare selectors; staat de sleutel onder een eigen naam, dan is dit in orde.", state: "warning" as CheckState },
              ] as (Note | false | 0 | undefined)[]
              )
                .filter((x): x is Note => !!x)
                .map((x) => (
                  <div key={x.title} className="border-t border-line pt-3">
                    <div className={`font-semibold ${x.state && x.state !== "ok" ? tone[x.state] : ""}`}>{x.title}</div>
                    {x.text && <div className="text-fg-2">{x.text}</div>}
                  </div>
                ))}
              <label className="flex items-center justify-between gap-2 border-t border-line pt-3">
                Melding bij problemen
                <input type="checkbox" checked={notice} onChange={(e) => void toggleNotice(e.target.checked)} className="size-4 accent-fg" />
              </label>
              <div className="border-t border-line pt-3">
                <Button variant="ghost" isDisabled={busy !== undefined} onPress={() => act("remove", "domains.remove", { name: current.name }).then(() => setSelected(undefined))}>
                  {busy === "remove" ? "Verwijderen…" : "Verwijderen"}
                </Button>
              </div>
            </aside>
          )}
          {!current && name && (
            <aside aria-label={name} className={`${card} flex max-w-[320px] min-w-0 flex-[1_1_280px] flex-col gap-3.5 p-4`}>
              <div>
                <div className="text-(length:--text-sm) font-medium text-fg-2">Domein</div>
                <h2 className={`m-0 mt-0.5 text-(length:--text-md) font-semibold break-all ${mono}`}>{name}</h2>
                <div className="text-fg-2">{busy === "check" || busy === "add" ? "Wordt gecontroleerd…" : "Nog niet gecontroleerd"}</div>
              </div>
              <div className="border-t border-line pt-3">
                <Button variant="ghost" isDisabled={busy !== undefined} onPress={() => act("remove", "domains.remove", { name }).then(() => setSelected(undefined))}>
                  {busy === "remove" ? "Verwijderen…" : "Verwijderen"}
                </Button>
              </div>
            </aside>
          )}
        </div>
      )}
    </>
  );
}
