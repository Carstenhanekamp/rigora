import { checkDomains, domainOf, liveNet, NO_RECORD, type Net } from "@rigora/adapters";
import { readConfig, updateConfig, writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { DomainCheck, DomainsOverview } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const DOMAIN_TTL = 86_400_000; // project document 2.8: daily

// The domain names are shared in .rigora/config.json; the last results stay on this computer.
const cacheFile = (root: string) => join(cacheDir(), `domains-${createHash("sha256").update(root).digest("hex").slice(0, 16)}.json`);
// Names as a user may have typed them in config.json by hand: cleaned like the app does, others left out.
const namesOf = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : []).map((n) => (typeof n === "string" ? domainOf(n) : undefined)).filter((n): n is string => !!n))];

export async function readDomains(root: string): Promise<DomainsOverview> {
  const names = namesOf((await readConfig(root).catch((): Record<string, unknown> => ({}))).domains);
  const cached: DomainCheck[] = await readFile(cacheFile(root), "utf8").then(JSON.parse).catch(() => []);
  const checks = names.map((n) => cached.find((c) => c.name === n)).filter((c): c is DomainCheck => !!c);
  return { names, checks, checkedAt: checks.length ? Math.min(...checks.map((c) => c.checkedAt)) : undefined };
}

// Checks every name, or the ones given, and keeps the results of the others.
export async function refreshDomains(root: string, only?: string[], net: Net = liveNet()): Promise<DomainsOverview> {
  const { names, checks } = await readDomains(root);
  const fresh = await checkDomains(only ? names.filter((n) => only.includes(n)) : names, net);
  // Every lookup failed without an answer: this computer is offline, not every domain broken. Keep the last results.
  // A broken domain (dead name servers) fails the same way, so a well-known name decides.
  if (fresh.length && fresh.every((c) => c.dns.state === "error" && c.dns.error !== NO_RECORD) && !(await net.a("example.com").then((a) => a.length > 0, () => false)))
    throw new Error("Geen antwoord van DNS; ben je offline? De vorige controle blijft staan.");
  const merged = names.map((n) => fresh.find((c) => c.name === n) ?? checks.find((c) => c.name === n)).filter((c): c is DomainCheck => !!c);
  await writeJson(cacheFile(root), merged);
  return readDomains(root);
}

export const isStale = (o: DomainsOverview, now = Date.now()) => o.names.length > o.checks.length || (o.checkedAt !== undefined && now - o.checkedAt > DOMAIN_TTL);

export async function setDomain(root: string, input: string, on: boolean): Promise<string> {
  const name = domainOf(input);
  if (!name) throw new Error(`${input} is geen domeinnaam`);
  await updateConfig(root, "domains", (value) => {
    const names = namesOf(value).filter((n) => n !== name);
    return on ? [...names, name] : names;
  });
  return name;
}

const days = (at: number | undefined, now: number) => (at === undefined ? undefined : Math.floor((at - now) / 86_400_000));
const mark = { ok: "ok", warning: "warn", error: "FAIL", none: "–" } as const;

// One line per domain, then the records to add.
export function formatDomains(o: DomainsOverview, now = Date.now()): string {
  if (!o.names.length) return "No domains yet. Add them in the app (Domeinen) or to .rigora/config.json under \"domains\".";
  const width = Math.max(...o.names.map((n) => n.length)) + 2;
  const lines = o.names.map((n) => {
    const c = o.checks.find((x) => x.name === n);
    if (!c) return `${n.padEnd(width)}not checked yet`;
    const dns = c.dns.state === "ok" ? `${c.dns.type} → ${c.dns.target ?? c.dns.values[0]}` : `DNS ${mark[c.dns.state]} ${c.dns.error ?? ""}`.trim();
    const ssl = c.ssl.state === "none" ? "" : c.ssl.error ? `SSL ${mark[c.ssl.state]} ${c.ssl.error}` : `SSL ${days(c.ssl.expires, now)}d`;
    const reg = c.registration.state === "none" ? "" : c.registration.error ? `registration ${mark[c.registration.state]} ${c.registration.error}` : `registration ${days(c.registration.expires, now) ?? "?"}d`;
    const mail = c.mail.state === "none" ? "" : `mail ${mark[c.mail.state]}` + (c.mail.error ? ` ${c.mail.error}` : ` (SPF ${c.mail.spf ? "ok" : "missing"}, DKIM ${c.mail.dkim ? "ok" : "not found"}, DMARC ${c.mail.dmarc ? "ok" : "missing"})`);
    return [n.padEnd(width) + dns, ssl, reg, mail].filter(Boolean).join("  ·  ");
  });
  const fixes = o.checks.flatMap((c) => c.fixes.map((f) => `${c.apex}  ${f.record.type} ${f.record.name}  "${f.record.value}"  (${f.title}${c.provider ? `; DNS at ${c.provider.name}` : ""})`));
  const age = o.checkedAt ? `Checked ${Math.round((now - o.checkedAt) / 60_000)} min ago.` : "";
  return [...lines, ...(fixes.length ? ["Records to add (Rigora never changes DNS; the user adds them):", ...fixes] : []), age].filter(Boolean).join("\n");
}
