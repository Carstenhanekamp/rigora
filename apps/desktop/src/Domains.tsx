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
const daysText = (d: number) => (d === 1 ? "1 day" : `${d} days`);
const tone: Record<CheckState, string> = { ok: "", warning: "text-warning-fg", error: "text-error-fg", none: "text-fg-2" };

export function Mark({ state, children }: { state: CheckState; children: ReactNode }) {
  if (state === "none") return <span className="text-fg-2">{children}</span>;
  const ok = state === "ok";
  return (
    <span className={`inline-flex items-center gap-1 ${ok ? "whitespace-nowrap" : tone[state]}`}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={ok ? "text-live-fg" : undefined}>
        {ok ? <path d="m3.5 8.5 3 3 6-7" /> : state === "warning" ? <path d="M8 4v5M8 11.5v.1" /> : <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />}
      </svg>
      <span className="sr-only">{ok ? "ok:" : state === "warning" ? "warning:" : "error:"}</span>
      {children}
    </span>
  );
}

type Note = { title: string; text?: string; state?: CheckState };
const dnsText = (c: DomainCheck) => (c.dns.state === "ok" ? `${c.dns.type} → ${c.dns.target ?? c.dns.values[0]}` : (c.dns.error ?? "–"));
const sslText = (c: DomainCheck) => (c.ssl.state === "none" ? "–" : c.ssl.error ?? (c.ssl.expires ? daysText(daysTo(c.ssl.expires)) : "–"));
const regText = (c: DomainCheck) => (c.registration.state === "none" && !c.registration.error ? "–" : c.registration.error ?? (c.registration.expires ? daysText(daysTo(c.registration.expires)) : "ok"));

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
      () => setFailed("Copying did not work; select the value and copy it yourself."),
    );

  const d = load.state === "ready" ? load.domains : undefined;
  const checks = d?.checks ?? [];
  const name = d?.names.includes(selected ?? "") ? selected! : d?.names[0];
  const current = checks.find((c) => c.name === name);
  const detail = d && (d.names.length ? `${d.names.length === 1 ? "1 domain" : `${d.names.length} domains`}${stale ? ` · ${staleText(stale, d.checkedAt)}` : d.checkedAt ? ` · checked ${ago(d.checkedAt)}` : ""}` : undefined);

  const addForm = (
    <form onSubmit={add} className={`${card} flex flex-wrap items-center gap-2 px-4 py-3`}>
      <label htmlFor="domain-input" className="font-medium">
        Domain
      </label>
      <input
        id="domain-input"
        autoFocus
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="example.com"
        spellCheck={false}
        autoCapitalize="off"
        className={`h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 ${mono}`}
      />
      <Button type="submit" variant="primary" isDisabled={!input.trim() || busy !== undefined}>
        {busy === "add" ? "Adding…" : "Add"}
      </Button>
      <Button onPress={() => (setAdding(false), setInput(""))}>Cancel</Button>
    </form>
  );

  const ssl = checks.filter((c) => c.ssl.expires && !c.ssl.error).sort((a, b) => a.ssl.expires! - b.ssl.expires!)[0];
  const reg = checks.filter((c) => c.registration.expires).sort((a, b) => a.registration.expires! - b.registration.expires!)[0];
  const mailBad = checks.find((c) => c.mail.state === "error" || c.mail.state === "warning");
  const withMail = checks.filter((c) => c.mail.state !== "none");
  const dnsOk = checks.filter((c) => c.dns.state === "ok").length;
  const tiles = [
    { label: "DNS", value: `${dnsOk} of ${checks.length}`, sub: "point to a target", state: (dnsOk < checks.length ? "error" : "ok") as CheckState },
    ssl
      ? { label: "SSL", value: daysText(daysTo(ssl.ssl.expires!)), sub: "next renewal", state: ssl.ssl.state }
      : { label: "SSL", value: "–", sub: "no certificate read yet", state: "none" as CheckState },
    reg
      ? { label: "Registration", value: daysText(daysTo(reg.registration.expires!)), sub: `${reg.name} expires`, state: reg.registration.state }
      : { label: "Registration", value: "–", sub: "no expiry date known", state: "none" as CheckState },
    mailBad
      ? {
          label: "Mail",
          value: mailBad.mail.error ? "Error" : mailBad.mail.dmarc === false ? "DMARC missing" : mailBad.mail.spf === false ? "SPF missing" : "DKIM not found",
          sub: mailBad.name,
          state: mailBad.mail.state,
        }
      : { label: "Mail", value: withMail.length ? "OK" : "–", sub: withMail.length ? "SPF, DKIM and DMARC" : "no mail on these domains", state: "ok" as CheckState },
  ];

  return (
    <>
      <TopBar crumbs={[project.name, "Domains"]} detail={detail}>
        {d && d.names.length > 0 && (
          <Button isDisabled={busy !== undefined} onPress={() => act("check", "domains.check")}>
            {busy === "check" ? "Checking…" : stale ? "Try again" : "Check now"}
          </Button>
        )}
        {d && (
          <Button variant="primary" isDisabled={adding} onPress={() => setAdding(true)}>
            Add domain
          </Button>
        )}
      </TopBar>
      {load.state === "loading" ? (
        <Panel title="Domains">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Domains">
          <PanelState error title="Domains could not be read" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Try again</Button>
          </PanelState>
        </Panel>
      ) : !d.names.length ? (
        <div className="flex flex-col gap-3">
          {failed && <ErrorLine>{failed}</ErrorLine>}
          {adding ? (
            addForm
          ) : (
            <Panel title="Domains">
              <PanelState title="No domains yet" text="Add the domain of your site. Rigora checks DNS, SSL, registration and mail, and never changes anything itself.">
                <Button variant="primary" onPress={() => setAdding(true)}>
                  Add domain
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
                    <th scope="col" className="w-[26%] px-4 py-2 font-medium">Domain</th>
                    <th scope="col" className="w-[20%] px-4 py-2 font-medium">DNS</th>
                    <th scope="col" className="w-[14%] px-4 py-2 font-medium">SSL expires</th>
                    <th scope="col" className="w-[15%] px-4 py-2 font-medium">Registration</th>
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
                            {busy ? "Checking…" : "Not checked yet"}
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
                <div className="text-(length:--text-sm) font-medium text-fg-2">Domain</div>
                <h2 className={`m-0 mt-0.5 text-(length:--text-md) font-semibold break-all ${mono}`}>{current.name}</h2>
                <div className="text-fg-2">
                  {[current.registration.registrar && `registrar ${current.registration.registrar}`, current.provider && `DNS at ${current.provider.name}`].filter(Boolean).join(" · ") || (current.name !== current.apex ? `part of ${current.apex}` : "")}
                </div>
              </div>
              {current.fixes.map((f) => {
                const key = `${current.name}:${f.title}`;
                const where = current.provider?.name ?? "your DNS provider";
                return (
                  <div key={key} className="border-t border-line pt-3">
                    <div className="mb-1 font-semibold">{f.title}: add this record at {where}</div>
                    <dl className="m-0 grid grid-cols-[64px_1fr] overflow-hidden rounded-(--radius-sm) border border-line text-(length:--text-sm)">
                      {(["type", "name", "value"] as const).map((label, i) => (
                        <div key={label} className="contents">
                          <dt className={`bg-surface px-2.5 py-1.5 font-(family-name:--font-sans) text-fg-2 ${i ? "border-t border-line" : ""}`}>{label}</dt>
                          <dd className={`m-0 px-2.5 py-1.5 break-all ${mono} ${i ? "border-t border-line" : ""}`}>{[f.record.type, f.record.name, f.record.value][i]}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button onPress={() => copy(key, f.record.value)}>{copied === key ? "Copied" : "Copy record"}</Button>
                      {current.provider?.url && <Button onPress={() => openUrl(current.provider!.url!).catch((e) => setFailed(String(e)))}>Open DNS at {current.provider.name}</Button>}
                    </div>
                  </div>
                );
              })}
              {(
                [
                current.dns.state === "error" && { title: "DNS", text: current.dns.error },
                current.ssl.state !== "none" && {
                  title: current.ssl.error ? "SSL" : `SSL expires in ${daysText(daysTo(current.ssl.expires!))}`,
                  text: current.ssl.error ?? (current.ssl.issuer ? `issued by ${current.ssl.issuer}` : undefined),
                  state: current.ssl.state,
                },
                (current.registration.expires || current.registration.error) && {
                  title: current.registration.error ? "Registration" : `Registration expires in ${daysText(daysTo(current.registration.expires!))}`,
                  text: current.registration.error ?? new Date(current.registration.expires!).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
                  state: current.registration.state,
                },
                current.mail.dkim === false && { title: "DKIM not found", text: "Not under the common selectors; if the key is under a name of its own, this is fine.", state: "warning" as CheckState },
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
                Notify me of problems
                <input type="checkbox" checked={notice} onChange={(e) => void toggleNotice(e.target.checked)} className="size-4 accent-fg" />
              </label>
              <div className="border-t border-line pt-3">
                <Button variant="ghost" isDisabled={busy !== undefined} onPress={() => act("remove", "domains.remove", { name: current.name }).then(() => setSelected(undefined))}>
                  {busy === "remove" ? "Deleting…" : "Delete"}
                </Button>
              </div>
            </aside>
          )}
          {!current && name && (
            <aside aria-label={name} className={`${card} flex max-w-[320px] min-w-0 flex-[1_1_280px] flex-col gap-3.5 p-4`}>
              <div>
                <div className="text-(length:--text-sm) font-medium text-fg-2">Domain</div>
                <h2 className={`m-0 mt-0.5 text-(length:--text-md) font-semibold break-all ${mono}`}>{name}</h2>
                <div className="text-fg-2">{busy === "check" || busy === "add" ? "Checking…" : "Not checked yet"}</div>
              </div>
              <div className="border-t border-line pt-3">
                <Button variant="ghost" isDisabled={busy !== undefined} onPress={() => act("remove", "domains.remove", { name }).then(() => setSelected(undefined))}>
                  {busy === "remove" ? "Deleting…" : "Delete"}
                </Button>
              </div>
            </aside>
          )}
        </div>
      )}
    </>
  );
}
