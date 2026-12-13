import { crawlSite, domainOf, liveWeb, type Web } from "@rigora/adapters";
import { buildReport, type SourceOf } from "@rigora/checks";
import { readConfig, writeJson } from "@rigora/core";
import { cacheDir, matchesRoute } from "@rigora/index";
import type { FindabilityOverview, FindabilityReport, FindIssue, StructureRoute } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isUrl, readEnvironments } from "./hosting.ts";

export const FIND_TTL = 86_400_000; // daily, like Domeinen

const cacheFile = (root: string) => join(cacheDir(), `findability-${createHash("sha256").update(root).digest("hex").slice(0, 16)}.json`);

// The production address from Hosting, else the first domain from Domeinen.
export async function siteOf(root: string): Promise<string | undefined> {
  const prod = (await readEnvironments(root).catch(() => [])).find((e) => e.kind === "production" && e.url && isUrl(e.url))?.url;
  if (prod) return new URL(prod).origin;
  const domains = (await readConfig(root).catch((): Record<string, unknown> => ({}))).domains;
  const first = Array.isArray(domains) ? domains.map((d) => (typeof d === "string" ? domainOf(d) : undefined)).find(Boolean) : undefined;
  return first ? `https://${first}` : undefined;
}

export async function readFindability(root: string): Promise<FindabilityOverview> {
  const [site, report] = await Promise.all([siteOf(root), readFile(cacheFile(root), "utf8").then((t) => JSON.parse(t) as FindabilityReport).catch(() => undefined)]);
  return { site, ...(report ? { report } : {}) };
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

export async function refreshFindability(root: string, routes: Parameters<typeof sourcesOf>[0], web: Web = liveWeb()): Promise<FindabilityOverview> {
  const site = await siteOf(root);
  if (!site) return { site };
  const { paths, sourceOf } = sourcesOf(routes);
  const report = buildReport(await crawlSite(site, paths, web), sourceOf);
  await writeJson(cacheFile(root), report);
  return { site, report };
}

export const isFindStale = (o: FindabilityOverview, now = Date.now()) => !!o.site && (!o.report || o.report.site !== o.site || now - o.report.checkedAt > FIND_TTL);

const MAX = 20;
const where = (i: FindIssue) => (i.cms ? `CMS: ${i.cms} (${i.file})` : (i.file ?? ""));
const pagesText = (i: FindIssue) => (i.paths.length ? (i.paths.length <= 2 ? i.paths.join(", ") : `${i.paths.length} pages`) : "site");

// A summary line, then one line per problem; with a page, that page's rules.
export function formatFindability(o: FindabilityOverview, page?: string, now = Date.now()): string {
  if (!o.site) return "No site address. Add the production URL on the Hosting screen or a domain on Domeinen (.rigora/config.json).";
  const r = o.report;
  if (!r) return `${o.site} has not been crawled yet; call with fresh.`;
  if (page) {
    const p = r.pages.find((x) => x.path === page);
    if (!p) return `No page ${page} in the last crawl. Pages: ${r.pages.slice(0, 30).map((x) => x.path).join(", ")}`;
    const head = `${p.path} · ${p.state === "ok" ? `SEO ${p.seo} · GEO ${p.geo}` : p.state === "redirect" ? `redirects to ${p.to}` : p.state === "noindex" ? "noindex" : `status ${p.status}`}${p.source ? ` · ${p.source.kind === "cms" ? `CMS ${p.source.collection}, ` : ""}${p.source.file}` : ""}`;
    const mark = { ok: "ok  ", warning: "warn", error: "FAIL" } as const;
    return [head, ...(p.title ? [`Title: ${p.title}`] : []), ...(p.description ? [`Description: ${p.description}`] : []), ...(p.schema.length ? [`Structured data: ${p.schema.join(", ")}`] : []), ...p.rules.map((x) => `${mark[x.state]}  ${x.text}${x.sub ? ` (${x.sub})` : ""}`)].join("\n");
  }
  const scored = r.pages.filter((p) => p.state === "ok").length;
  const errors = r.issues.filter((i) => i.severity === "error").length;
  const ago = Math.round((now - r.checkedAt) / 60_000);
  const bots = r.bots.filter((b) => b.kind !== "training");
  const speed = r.speed && ("error" in r.speed ? `Speed: ${r.speed.error}` : `Speed (home, mobile, ${r.speed.source}): ${[r.speed.lcp !== undefined && `LCP ${(r.speed.lcp / 1000).toFixed(1)} s`, r.speed.inp !== undefined && `INP ${Math.round(r.speed.inp)} ms`, r.speed.cls !== undefined && `CLS ${r.speed.cls.toFixed(2)}`].filter(Boolean).join(" · ")}`);
  return [
    `${r.site} · ${r.pages.length} pages crawled, ${scored} indexable · health ${r.health ?? "–"}/100 · GEO ${r.geo ?? "–"}/100 · ${errors} errors, ${r.issues.length - errors} warnings · ${ago < 60 ? `${ago} min` : `${Math.round(ago / 60)} h`} ago`,
    ...r.issues.slice(0, MAX).map((i) => `${i.severity.padEnd(7)}  ${i.title}  ${pagesText(i)}  ${where(i)}`.trimEnd()),
    ...(r.issues.length > MAX ? [`… ${r.issues.length - MAX} more`] : []),
    `AI search crawlers allowed: ${bots.filter((b) => b.allowed).length} of ${bots.length} · llms.txt ${r.llms.found ? "found" : "missing"} · sitemap ${r.sitemap.found ? `${r.sitemap.urls} URLs` : "missing"}`,
    ...(speed ? [speed] : []),
    "Search Console and Bing: not connected. Ask for one page with page.",
  ].join("\n");
}
