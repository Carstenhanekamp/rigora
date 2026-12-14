import { BING_DAYS, BING_ERRORS, BING_KEY, bingStats, crawlSite, domainOf, liveWeb, type Web } from "@rigora/adapters";
import { buildReport, withKeywords, type SourceOf } from "@rigora/checks";
import { readConfig, updateConfig, writeJson } from "@rigora/core";
import { cacheDir, matchesRoute } from "@rigora/index";
import type { BingStats, FindabilityOverview, FindabilityReport, FindIssue, StructureRoute } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isUrl, readEnvironments } from "./hosting.ts";

export const FIND_TTL = 86_400_000; // daily, like Domeinen

export const MAX_SITES = 5;

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
// One report per project and site (plan 0025); the file of plan 0020 had one per project.
const cacheFile = (root: string, site: string) => join(cacheDir(), `findability-${hash(root)}-${hash(site)}.json`);
const oldCacheFile = (root: string) => join(cacheDir(), `findability-${hash(root)}.json`);
const readJson = (file: string) => readFile(file, "utf8").then((t) => JSON.parse(t) as FindabilityReport);
const readCache = (root: string, site: string) =>
  readJson(cacheFile(root, site))
    .catch(() => readJson(oldCacheFile(root)))
    .then((r) => (r.site === site ? r : undefined), () => undefined);

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
// An http(s) URL as its origin, or undefined.
export const siteUrlOf = (input: string) => {
  const s = input.trim();
  const url = URL.canParse(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`) ? new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`) : undefined;
  return url && /^https?:$/.test(url.protocol) && domainOf(url.hostname) ? url.origin : undefined;
};
// One pass: the first entry of each host wins, with or without www.
const dedupe = (sites: string[]) => {
  const seen = new Set<string>();
  return sites.filter((s) => {
    const host = bare(new URL(s).hostname);
    return !seen.has(host) && !!seen.add(host);
  });
};
const READ_AT_MOST = 50; // a long hand-edited list is cut before any parsing

// For saving: every entry must be a site, and at most MAX_SITES remain after duplicates go.
export function cleanSites(input: unknown): string[] {
  if (!Array.isArray(input)) throw new Error("Geen lijst met sites");
  if (input.length > READ_AT_MOST) throw new Error(`Hoogstens ${MAX_SITES} sites`);
  const sites = input.map((x) => {
    const url = typeof x === "string" ? siteUrlOf(x) : undefined;
    if (!url) throw new Error(`${String(x)} is geen adres van een site (https://…)`);
    return url;
  });
  const unique = dedupe(sites);
  if (unique.length > MAX_SITES) throw new Error(`Hoogstens ${MAX_SITES} sites`);
  return unique;
}

// As saved in config.json; a hand-edited list is cleaned without failing. undefined: no list saved (also an empty one).
async function savedSites(root: string): Promise<string[] | undefined> {
  const value = ((await readConfig(root).catch((): Record<string, unknown> => ({}))).findability as { sites?: unknown } | undefined)?.sites;
  if (!Array.isArray(value)) return undefined;
  const sites = dedupe(value.slice(0, READ_AT_MOST).map((x) => (typeof x === "string" ? siteUrlOf(x) : undefined)).filter((x): x is string => !!x)).slice(0, MAX_SITES);
  return sites.length ? sites : undefined;
}

export async function setSites(root: string, input: unknown): Promise<string[]> {
  const sites = cleanSites(input);
  await updateConfig(root, "findability", (old) => ({ ...(old && typeof old === "object" ? old : {}), sites }));
  return sites;
}

// Focus keywords (board VindPaginas): findability.keywords in config.json, per site and page path.
const MAX_KEYWORD = 100;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
async function readKeywords(root: string, site: string): Promise<Record<string, string>> {
  const all = ((await readConfig(root).catch((): Record<string, unknown> => ({}))).findability as { keywords?: unknown } | undefined)?.keywords;
  const mine = isRecord(all) ? all[site] : undefined;
  if (!isRecord(mine)) return {};
  return Object.fromEntries(Object.entries(mine).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= MAX_KEYWORD && e[0].startsWith("/")));
}

// keyword "" removes it. site: one of the list, as in readFindability.
export async function setKeyword(root: string, site: unknown, path: unknown, keyword: unknown): Promise<FindabilityOverview> {
  const { sites } = await readFindability(root);
  const target = typeof site === "string" && site ? pickSite(sites, site) : sites[0];
  if (!target) throw new Error("Geen site");
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 500) throw new Error("Geen pad van een pagina");
  if (typeof keyword !== "string") throw new Error("Geen zoekterm");
  const kw = keyword.trim().replace(/\s+/g, " ");
  if (kw.length > MAX_KEYWORD) throw new Error(`Een zoekterm is hoogstens ${MAX_KEYWORD} tekens`);
  await updateConfig(root, "findability", (old) => {
    const f = isRecord(old) ? old : {};
    const all = isRecord(f.keywords) ? f.keywords : {};
    const { [path]: _, ...rest } = isRecord(all[target]) ? all[target] : {};
    const mine = kw ? { ...rest, [path]: kw } : rest;
    const { [target]: __, ...others } = all;
    return { ...f, keywords: Object.keys(mine).length ? { ...others, [target]: mine } : others };
  });
  return readFindability(root, target);
}

// The production address from Hosting; without it, the domains from Domeinen in order (at most 5).
export async function sitesOf(root: string): Promise<{ production?: string; domains: string[] }> {
  const prod = (await readEnvironments(root).catch(() => [])).find((e) => e.kind === "production" && e.url && isUrl(e.url))?.url;
  if (prod) return { production: new URL(prod).origin, domains: [] };
  const list = (await readConfig(root).catch((): Record<string, unknown> => ({}))).domains;
  const names = Array.isArray(list) ? list.map((d) => (typeof d === "string" ? domainOf(d) : undefined)).filter((d): d is string => !!d) : [];
  return { domains: [...new Set(names)].slice(0, MAX_SITES).map((d) => `https://${d}`) };
}

// Without a saved list, the automatic choice: the production address, else the domain last crawled, else the first domain.
async function autoSite(root: string): Promise<string | undefined> {
  const { production, domains } = await sitesOf(root);
  if (production) return production;
  const crawled = (await Promise.all(domains.map((d) => readCache(root, d)))).filter((r): r is FindabilityReport => !!r).sort((a, b) => b.checkedAt - a.checkedAt)[0];
  return crawled?.site ?? domains[0];
}

// site: one of the list (a URL or its host); default the first.
export async function readFindability(root: string, site?: string): Promise<FindabilityOverview> {
  const saved = await savedSites(root);
  const sites = saved ?? [await autoSite(root)].filter((s): s is string => !!s);
  const shown = site ? pickSite(sites, site) : sites[0];
  const report = shown ? await readCache(root, shown) : undefined;
  return { site: shown, sites, custom: !!saved, ...(report ? { report: withKeywords(report, await readKeywords(root, report.site)) } : {}) };
}

export function pickSite(sites: string[], site: string): string {
  const want = siteUrlOf(site);
  const hit = want && sites.find((s) => bare(new URL(s).hostname) === bare(new URL(want).hostname));
  if (!hit) throw new Error(`${site} is geen van de sites: ${sites.join(", ") || "geen"}`);
  return hit;
}

// The current report of every site, for the Issues page. primary: the first site in the list; named: more than one site is set.
export async function readFindabilityReports(root: string): Promise<(FindabilityReport & { primary: boolean; named: boolean })[]> {
  const { sites } = await readFindability(root);
  const named = sites.length > 1;
  return (await Promise.all(sites.map(async (s, i) => ((r) => r && { ...r, primary: i === 0, named })(await readCache(root, s))))).filter((r) => !!r);
}

// Only a report of the current site counts; an old one of another address is left out.
export const currentReport = (o: FindabilityOverview) => (o.report && o.report.site === o.site ? o.report : undefined);

// The first domain that serves HTML on its home page, else the first that answers at all.
async function pickDomain(domains: string[], web: Web): Promise<string> {
  let answering: string | undefined;
  for (const d of domains) {
    const r = await web.get(`${d}/`).catch(() => undefined);
    if (r && r.status < 500) answering ??= d;
    if (r?.status === 200 && /html/i.test(r.headers["content-type"] ?? "")) return d;
  }
  return answering ?? domains[0];
}

// Static page routes are crawled too; a page's file is its route's, and a dynamic route that reads a collection is CMS content.
export function sourcesOf(routes: Pick<StructureRoute, "path" | "kind" | "file" | "collections">[]): { paths: string[]; sourceOf: SourceOf } {
  const pages = routes.filter((r) => r.kind === "page");
  const paths = pages.filter((r) => !r.path.includes("[")).map((r) => r.path);
  // Static routes before dynamic ones, so /blog wins over /[slug].
  const ordered = [...pages].sort((a, b) => Number(a.path.includes("[")) - Number(b.path.includes("[")));
  const sourceOf: SourceOf = (path) => {
    const r = ordered.find((x) => matchesRoute(path, x.path));
    if (!r) return undefined;
    const cms = r.path.includes("[") ? r.collections[0] : undefined;
    return { kind: cms ? "cms" : "code", file: r.file, ...(cms ? { collection: cms } : {}) };
  };
  return { paths, sourceOf };
}

// speed: also measure the home page with PageSpeed Insights; only when the user asked (a click, or fresh in MCP).
// site: one of the saved sites; without a saved list the automatic choice is crawled.
export async function refreshFindability(root: string, routes: Parameters<typeof sourcesOf>[0], web: Web = liveWeb(), speed = false, site?: string): Promise<FindabilityOverview> {
  const saved = await savedSites(root);
  let target: string | undefined;
  if (saved) target = site ? pickSite(saved, site) : saved[0];
  else {
    const { production, domains } = await sitesOf(root);
    target = production ?? (domains.length > 1 ? await pickDomain(domains, web) : domains[0]);
  }
  if (!target) return readFindability(root);
  const { paths, sourceOf } = sourcesOf(routes);
  const report = buildReport(await crawlSite(target, paths, web, Date.now(), speed), sourceOf);
  // A crawl that started later (a click while the automatic one ran) and finished first is kept.
  const newer = await readCache(root, target);
  if (!newer || newer.checkedAt <= report.checkedAt) await writeJson(cacheFile(root, target), report);
  return readFindability(root, target);
}

// Bing (decision 0030): an hour per site and key. Only good answers are kept, so a site verified a minute ago shows.
// The file name holds a hash of site and key, never the key itself.
const BING_TTL = 3_600_000;
const bingFile = (site: string, key: string) => join(cacheDir(), `bing-${hash(`${site}\n${key}`)}.json`);
export async function readBing(site: string, key: string, fetcher?: typeof fetch, now = Date.now()): Promise<BingStats> {
  const file = bingFile(site, key);
  const hit = await readFile(file, "utf8").then((t) => JSON.parse(t) as { at: number; stats: BingStats }, () => undefined);
  if (hit && now - hit.at < BING_TTL && hit.stats?.site === site) return hit.stats;
  const stats = await bingStats(site, key, fetcher, now);
  if (stats.state === "ok") await writeJson(file, { at: now, stats });
  return stats;
}

// For rigora_findability: the key from the OS keychain, then the (cached) numbers; never throws.
export async function bingLine(site: string, readKey: (name: string) => Promise<string | undefined>, fetcher?: typeof fetch): Promise<BingLine> {
  const key = await readKey(BING_KEY).catch(() => undefined);
  return key ? readBing(site, key, fetcher).catch((e: Error) => ({ state: "error" as const, message: e.message })) : undefined;
}

// undefined: no key on this computer (or Windows, where rigora mcp cannot read the keychain).
export type BingLine = BingStats | { state: "error"; message: string } | undefined;
const bingText = (b: BingLine) =>
  !b
    ? process.platform === "win32"
      ? "Bing: not available in rigora mcp on Windows (it cannot read the keychain there); see the Vindbaarheid screen."
      : "Bing: no API key on this computer (set it in Rigora's Instellingen)."
    : b.state === "error"
      ? `Bing: ${BING_ERRORS[b.message] ?? b.message}.`
      : b.state === "unverified"
        ? `Bing: ${new URL(b.site).host} is not verified in Bing Webmaster Tools with this key.`
        : `Bing, last ${BING_DAYS} days: ${b.clicks} clicks, ${b.impressions} impressions${b.queries.length ? ` · top queries: ${b.queries.slice(0, 3).map((q) => `${q.value} (${q.clicks})`).join(", ")}` : ""}`;

export const isFindStale = (o: FindabilityOverview, now = Date.now()) => !!o.site && (!o.report || o.report.site !== o.site || now - o.report.checkedAt > FIND_TTL);

const MAX = 20;
const where = (i: FindIssue) => (i.cms ? `CMS: ${i.cms} (${i.file})` : (i.file ?? ""));
const pagesText = (i: FindIssue) => (i.paths.length ? (i.paths.length <= 2 ? i.paths.join(", ") : `${i.paths.length} pages`) : "site");

const age = (at: number, now: number) => {
  const m = Math.round((now - at) / 60_000);
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

// With several sites (plan 0025): one line per site, the shown one marked.
function siteLines(o: FindabilityOverview, all: FindabilityReport[], now: number): string[] {
  if (o.sites.length < 2) return [];
  return [
    `${o.sites.length} sites; pick one with site:`,
    ...o.sites.map((s) => {
      const r = all.find((x) => x.site === s);
      const errors = r?.issues.filter((i) => i.severity === "error").length ?? 0;
      return `${s === o.site ? "→" : " "} ${new URL(s).host}  ${r ? `health ${r.health ?? "–"} · GEO ${r.geo ?? "–"} · ${errors} errors, ${r.issues.length - errors} warnings · ${age(r.checkedAt, now)} ago` : "not crawled yet"}`;
    }),
    "",
  ];
}

// A summary line, then one line per problem; with a page, that page's rules. all: the reports of every site.
export function formatFindability(o: FindabilityOverview, page?: string, now = Date.now(), all: FindabilityReport[] = [], bing?: BingLine): string {
  if (!o.site) return "No site address. Choose the sites on the Vindbaarheid screen, or add the production URL on Hosting or a domain on Domeinen.";
  const r = o.report;
  if (!r) return [...siteLines(o, all, now), `${o.site} has not been crawled yet; call with fresh.`].join("\n");
  if (page) {
    const p = r.pages.find((x) => x.path === page);
    if (!p) return `No page ${page} in the last crawl. Pages: ${r.pages.slice(0, 30).map((x) => x.path).join(", ")}`;
    const head = `${p.path} · ${p.state === "ok" ? `SEO ${p.seo} · GEO ${p.geo}` : p.state === "redirect" ? `redirects to ${p.to}` : p.state === "noindex" ? "noindex" : `status ${p.status}`}${p.source ? ` · ${p.source.kind === "cms" ? `CMS ${p.source.collection}, ` : ""}${p.source.file}` : ""}`;
    const mark = { ok: "ok  ", warning: "warn", error: "FAIL" } as const;
    return [head, ...(p.keyword ? [`Focus keyword: ${p.keyword}`] : []), ...(p.title ? [`Title: ${p.title}`] : []), ...(p.description ? [`Description: ${p.description}`] : []), ...(p.schema.length ? [`Structured data: ${p.schema.join(", ")}`] : []), ...p.rules.map((x) => `${mark[x.state]}  ${x.text}`)].join("\n");
  }
  const scored = r.pages.filter((p) => p.state === "ok").length;
  const errors = r.issues.filter((i) => i.severity === "error").length;
  const bots = r.bots.filter((b) => b.kind !== "training");
  const speed = !r.speed ? "Speed: not measured (ask with fresh)" : ("error" in r.speed ? `Speed: ${r.speed.error}` : `Speed (home, mobile, ${r.speed.source}): ${[r.speed.lcp !== undefined && `LCP ${(r.speed.lcp / 1000).toFixed(1)} s`, r.speed.inp !== undefined && `INP ${Math.round(r.speed.inp)} ms`, r.speed.cls !== undefined && `CLS ${r.speed.cls.toFixed(2)}`].filter(Boolean).join(" · ")}`);
  return [
    ...siteLines(o, all, now),
    `${r.site} · ${r.pages.length} pages crawled, ${scored} indexable · health ${r.health ?? "–"}/100 · GEO ${r.geo ?? "–"}/100 · ${errors} errors, ${r.issues.length - errors} warnings · ${age(r.checkedAt, now)} ago`,
    ...r.issues.slice(0, MAX).map((i) => `${i.severity.padEnd(7)}  ${i.title}  ${pagesText(i)}  ${where(i)}`.trimEnd()),
    ...(r.issues.length > MAX ? [`… ${r.issues.length - MAX} more`] : []),
    `AI search crawlers allowed: ${bots.filter((b) => b.allowed).length} of ${bots.length} · llms.txt ${r.llms.found ? "found" : "missing"} · sitemap ${r.sitemap.found ? `${r.sitemap.urls} URLs` : "missing"}`,
    speed,
    bingText(bing),
    "Search Console: not connected. Ask for one page with page.",
  ].join("\n");
}
