import type { FindabilityReport, FindCategory, FindGroup, FindIssue, FindPage, FindRule, FindSpeed } from "@rigora/protocol";
import { sameHost, scanHtml, type PageFacts } from "./html.ts";
import { AI_BOTS, isAllowed, parseRobots } from "./robots.ts";

// Vindbaarheid (plan 0020): rules over the live pages and the site's public files, scores as on the board.

export interface Fetched {
  status: number;
  url: string; // after redirects
  hops: number; // redirects followed
  headers: Record<string, string>; // lower-case names
  body: string;
}

export interface Crawl {
  site: string; // "https://example.com", no trailing slash
  at: number;
  robots?: Fetched;
  sitemap: { found: boolean; urls: string[] };
  llms?: Fetched;
  http?: Fetched; // the home page asked over http://
  pages: { path: string; res?: Fetched; error?: string }[];
  speed?: FindSpeed | { error: string };
}

export type SourceOf = (path: string) => FindPage["source"];

// The problem's name on Techniek, the Issues page and in MCP, per failing rule id.
const TITLES: Record<string, string> = {
  "title-missing": "Titel ontbreekt",
  "title-long": "Titel langer dan 60 tekens",
  "title-short": "Titel korter dan 30 tekens",
  "description-missing": "Meta-description ontbreekt",
  "description-long": "Meta-description langer dan 155 tekens",
  "description-short": "Meta-description korter dan 50 tekens",
  h1: "Niet precies één H1-kop",
  alt: "Afbeeldingen zonder alt-tekst",
  "links-out": "Minder dan 2 interne links in de tekst",
  "links-in": "Minder dan 2 interne links naar de pagina",
  status: "Pagina geeft een foutcode",
  "canonical-missing": "Geen canonical",
  "canonical-other": "Canonical wijst naar een andere pagina",
  sitemap: "Ontbreekt in sitemap.xml",
  blocked: "Geblokkeerd in robots.txt",
  redirect: "Redirectketen",
  viewport: "Geen viewport ingesteld",
  mixed: "Onveilige http-bronnen op een https-pagina",
  "ai-questions": "Koppen zijn geen vragen",
  "ai-lists": "Geen lijsten",
  "ai-numbers": "Weinig concrete cijfers",
  "ai-sources": "Geen externe bronnen",
  "ai-schema": "Geen gestructureerde data",
  "ai-faq": "FAQPage ontbreekt op een FAQ-pagina",
  "ai-author": "Auteur of datum ontbreekt",
  "schema-modified": "Article zonder dateModified",
};

const rule = (id: string, group: FindGroup, category: FindCategory, ok: boolean, okText: string, bad: { id?: string; state?: "warning" | "error"; text: string }): FindRule =>
  ok ? { id: id, group, category, state: "ok", text: okText } : { id: bad.id ?? id, group, category, state: bad.state ?? "warning", text: bad.text };

const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const same = (a: string, b: string) => {
  const [x, y] = [new URL(a), new URL(b)];
  return sameHost(x.hostname, y.hostname) && x.pathname.replace(/(.)\/$/, "$1") === y.pathname.replace(/(.)\/$/, "$1");
};
// Content heuristics: on the screen and in MCP, not on the Issues page (too much noise there).
const SCREEN_ONLY = new Set(["ai-questions", "ai-lists", "ai-numbers", "ai-sources", "ai-schema", "links-in", "links-out"]);
const ARTICLE = ["Article", "BlogPosting", "NewsArticle", "TechArticle"];
export const isFaqPath = (path: string) => /(^|\/)(faqs?|veelgestelde-vragen|frequently-asked-questions)(\/|$)/i.test(path);

// Rules for one indexable page. linksIn: other crawled pages that link here; inSitemap undefined: no sitemap.
export function pageRules(f: PageFacts, ctx: { url: string; path: string; hops: number; linksIn: number; inSitemap?: boolean; allowed: boolean }): FindRule[] {
  const t = f.title?.length ?? 0;
  const m = f.description?.length ?? 0;
  const questions = f.headings.filter((h) => h.endsWith("?")).length;
  const rules: FindRule[] = [
    !f.title
      ? rule("title", "seo", "meta", false, "", { id: "title-missing", state: "error", text: "Titel ontbreekt" })
      : rule("title", "seo", "meta", t >= 30 && t <= 60, `Titel ${t} tekens`, { id: t > 60 ? "title-long" : "title-short", text: `Titel ${t} tekens` }),
    !f.description
      ? rule("description", "seo", "meta", false, "", { id: "description-missing", state: "error", text: "Meta-description ontbreekt" })
      : rule("description", "seo", "meta", m >= 50 && m <= 155, `Meta-description ${m} tekens`, { id: m > 155 ? "description-long" : "description-short", text: `Meta-description ${m} tekens` }),
    rule("h1", "seo", "meta", f.h1 === 1, "Eén H1-kop", { state: "error", text: f.h1 ? `${f.h1} H1-koppen` : "Geen H1-kop" }),
    ...(f.images ? [rule("alt", "seo", "img", !f.imagesWithoutAlt, `Alt-tekst bij alle ${plural(f.images, "afbeelding", "afbeeldingen")}`, { text: `Alt-tekst bij ${f.images - f.imagesWithoutAlt} van ${f.images} afbeeldingen` })] : []),
    rule("links-out", "seo", "links", f.internal.length >= 2, `${plural(f.internal.length, "interne link", "interne links")} in de tekst`, { text: `${plural(f.internal.length, "interne link", "interne links")} in de tekst` }),
    ...(ctx.path === "/" ? [] : [rule("links-in", "seo", "links", ctx.linksIn >= 2, `${plural(ctx.linksIn, "pagina linkt", "pagina's linken")} hierheen`, { text: `${plural(ctx.linksIn, "pagina linkt", "pagina's linken")} hierheen` })]),
    !f.canonical
      ? rule("canonical", "tech", "canonical", false, "", { id: "canonical-missing", text: "Geen canonical" })
      : rule("canonical", "tech", "canonical", same(f.canonical, ctx.url), "Canonical klopt", { id: "canonical-other", state: "error", text: `Canonical wijst naar ${sameHost(new URL(f.canonical).hostname, new URL(ctx.url).hostname) ? new URL(f.canonical).pathname : f.canonical}` }),
    ...(ctx.inSitemap === undefined ? [] : [rule("sitemap", "tech", "sitemap", ctx.inSitemap, "In sitemap.xml", { text: "Ontbreekt in sitemap.xml" })]),
    rule("blocked", "tech", "robots", ctx.allowed, "Toegestaan in robots.txt", { state: "error", text: "Geblokkeerd in robots.txt" }),
    ...(ctx.hops >= 2 ? [rule("redirect", "tech", "redirect", false, "", { text: `Redirectketen van ${ctx.hops} stappen` })] : []),
    rule("viewport", "tech", "mobile", f.viewport, "Viewport ingesteld", { text: "Geen viewport ingesteld" }),
    ...(f.insecure ? [rule("mixed", "tech", "https", false, "", { text: `${plural(f.insecure, "bron", "bronnen")} via http://` })] : []),
    rule("ai-questions", "ai", "content", questions > 0, "Koppen als vragen", { text: f.headings.length ? "Koppen zijn geen vragen" : "Geen tussenkoppen" }),
    rule("ai-lists", "ai", "content", f.lists, "Lijsten met stappen of punten", { text: "Geen lijsten" }),
    rule("ai-numbers", "ai", "content", f.numbers, "Concrete cijfers", { text: "Weinig concrete cijfers" }),
    rule("ai-sources", "ai", "content", f.external > 0, "Externe bronnen", { text: "Geen externe bronnen" }),
    rule("ai-schema", "ai", "schema", f.schema.length > 0, "Gestructureerde data", { text: "Geen gestructureerde data" }),
    ...(questions >= 3 || isFaqPath(ctx.path) ? [rule("ai-faq", "ai", "schema", f.schema.includes("FAQPage"), "FAQ-schema aanwezig", { state: "error", text: "Geen FAQ-schema" })] : []),
    ...(f.article ? [rule("ai-author", "ai", "content", f.article.author && f.article.published, "Auteur en datum", { text: !f.article.published ? "Datum ontbreekt" : "Auteur ontbreekt" })] : []),
    ...(f.schema.some((s) => ARTICLE.includes(s)) && f.article && !f.article.modified ? [rule("schema-modified", "ai", "schema", false, "", { text: "Article zonder dateModified" })] : []),
  ];
  return rules;
}

export const score = (rules: FindRule[]) => Math.max(0, 100 - rules.reduce((a, r) => a + (r.state === "error" ? 18 : r.state === "warning" ? 7 : 0), 0));

// Focus keyword (board VindPaginas): every word of it in the title and in the meta-description, case and accents ignored.
const words = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const hasAll = (text: string | undefined, kw: string) => {
  const have = new Set(words(text ?? ""));
  return words(kw).every((w) => have.has(w));
};
export const keywordRules = (p: Pick<FindPage, "title" | "description">, kw: string): FindRule[] => [
  rule("kw-title", "seo", "meta", hasAll(p.title, kw), "Zoekterm in de titel", { text: "Zoekterm niet in de titel" }),
  rule("kw-description", "seo", "meta", hasAll(p.description, kw), "Zoekterm in de meta-description", { text: "Zoekterm niet in de meta-description" }),
];

// The saved keywords (path → keyword) on the pages of a report: their rules count in the SEO score and the health.
// Not in report.issues: the Issues page stays about the crawl alone.
export function withKeywords(r: FindabilityReport, keywords: Record<string, string>): FindabilityReport {
  if (!Object.keys(keywords).length) return r;
  const pages = r.pages.map((p) => {
    const kw = keywords[p.path];
    if (!kw || p.state !== "ok") return p;
    const rules = [...p.rules.filter((x) => !x.id.startsWith("kw-")), ...keywordRules(p, kw)];
    return { ...p, keyword: kw, rules, seo: score(rules.filter((x) => x.group !== "ai")) };
  });
  const scored = pages.filter((p) => p.state === "ok");
  return { ...r, pages, ...(scored.length ? { health: mean(scored.map((p) => p.seo!)) } : {}) };
}

const pathOf = (url: string) => new URL(url).pathname.replace(/(.)\/$/, "$1");
const mean = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : undefined);

export function buildReport(crawl: Crawl, sourceOf: SourceOf = () => undefined): FindabilityReport {
  const host = new URL(crawl.site).hostname;
  const robotsText = crawl.robots?.status === 200 ? crawl.robots.body : "";
  const robots = parseRobots(robotsText);
  const sitemapPaths = new Set(crawl.sitemap.urls.filter((u) => URL.canParse(u) && sameHost(new URL(u).hostname, host)).map(pathOf));
  // A sitemap that only names another domain says nothing about this one's pages: one site problem instead of one per page.
  const otherHost = crawl.sitemap.urls.length > 0 && !sitemapPaths.size ? crawl.sitemap.urls.map((u) => (URL.canParse(u) ? new URL(u).hostname : "")).find(Boolean) : undefined;
  const scanned = crawl.pages.map((p) => ({ ...p, facts: p.res?.status === 200 && /html/i.test(p.res.headers["content-type"] ?? "html") ? scanHtml(p.res.body, p.res.url) : undefined }));
  // Distinct pages that link to each path, from the content of the other pages.
  const inbound = new Map<string, Set<string>>();
  for (const p of scanned) for (const to of p.facts?.internal ?? []) if (to !== p.path) inbound.set(to, (inbound.get(to) ?? new Set()).add(p.path));

  const pages: FindPage[] = scanned.map((p) => {
    const source = sourceOf(p.path);
    const base = { path: p.path, status: p.res?.status ?? 0, schema: p.facts?.schema ?? [], ...(source ? { source } : {}) };
    if (!p.res) return { ...base, state: "error", rules: [{ id: "status", group: "tech", category: "index", state: "error", text: p.error ?? "Geen antwoord" }] };
    const to = sameHost(new URL(p.res.url).hostname, host) ? pathOf(p.res.url) : p.res.url;
    const chain = p.res.hops >= 2 ? [rule("redirect", "tech", "redirect", false, "", { text: `Redirectketen van ${p.res.hops} stappen` })] : [];
    if (to !== p.path) return { ...base, state: "redirect", to, rules: chain };
    if (p.res.status !== 200) return { ...base, state: "error", rules: [{ id: "status", group: "tech", category: "index", state: "error", text: `Pagina geeft ${p.res.status}` }] };
    const f = p.facts;
    if (!f) return { ...base, state: "noindex", rules: [] }; // not HTML: a feed, a file
    const head = { title: f.title, description: f.description };
    if (/noindex/i.test(`${f.robots ?? ""} ${p.res.headers["x-robots-tag"] ?? ""}`)) return { ...base, ...head, state: "noindex", rules: [{ id: "noindex", group: "tech", category: "index", state: "ok", text: "Bewust uitgesloten met noindex" }] };
    const rules = pageRules(f, { url: p.res.url, path: p.path, hops: p.res.hops, linksIn: inbound.get(p.path)?.size ?? 0, inSitemap: crawl.sitemap.found && !otherHost ? sitemapPaths.has(p.path) : undefined, allowed: isAllowed(robots, "Googlebot", p.path) });
    return { ...base, ...head, state: "ok", rules, seo: score(rules.filter((r) => r.group !== "ai")), geo: score(rules.filter((r) => r.group === "ai")) };
  });

  // One problem per failing rule, all pages it hits together.
  const grouped = new Map<string, FindIssue>();
  for (const page of pages)
    for (const r of page.rules) {
      if (r.state === "ok") continue;
      const key = `${r.id}:${r.state}`;
      const issue: FindIssue = grouped.get(key) ?? { rule: r.id, category: r.category, severity: r.state, title: TITLES[r.id] ?? r.text, paths: [], ...(SCREEN_ONLY.has(r.id) ? { screenOnly: true } : {}) };
      issue.paths.push(page.path);
      grouped.set(key, issue);
    }
  for (const issue of grouped.values()) {
    const sources = issue.paths.map((p) => pages.find((x) => x.path === p)?.source);
    if (sources.every((s) => s && s.file === sources[0]!.file)) Object.assign(issue, { file: sources[0]!.file }, sources[0]!.collection ? { cms: sources[0]!.collection } : {});
  }

  // The site as a whole.
  const site: FindIssue[] = [];
  const passed: FindabilityReport["passed"] = [];
  const check = (ok: boolean, category: FindCategory, okText: string, fail: Omit<FindIssue, "category" | "paths">) => (ok ? passed.push({ category, text: okText }) : site.push({ ...fail, category, paths: [] }));
  check(!!robotsText, "robots", "robots.txt bereikbaar", { rule: "robots-missing", severity: "warning", title: "robots.txt niet gevonden" });
  if (robotsText) check(robots.sitemaps.length > 0, "robots", "Sitemap vermeld in robots.txt", { rule: "robots-sitemap", severity: "warning", title: "Sitemap niet vermeld in robots.txt" });
  check(crawl.sitemap.found, "sitemap", "sitemap.xml gevonden", { rule: "sitemap-missing", severity: "error", title: "Geen sitemap.xml" });
  if (otherHost) site.push({ rule: "sitemap-host", category: "sitemap", severity: "warning", title: `sitemap.xml noemt alleen ${otherHost}`, paths: [] });
  check(crawl.site.startsWith("https:"), "https", "Site via HTTPS", { rule: "https", severity: "error", title: "Site niet via HTTPS" });
  if (crawl.http) check(crawl.http.url.startsWith("https:"), "https", "HTTP stuurt door naar HTTPS", { rule: "http-redirect", severity: "warning", title: "HTTP stuurt niet door naar HTTPS" });
  const bots = AI_BOTS.map((b) => ({ ...b, allowed: isAllowed(robots, b.name, "/") }));
  const blocked = bots.filter((b) => b.kind !== "training" && !b.allowed);
  check(!blocked.length, "robots", "AI-zoekcrawlers toegestaan", { rule: "ai-bots", severity: "warning", title: `AI-zoekcrawler geblokkeerd: ${blocked.map((b) => b.name).join(", ")}` });
  if (crawl.speed && !("error" in crawl.speed)) {
    const s = crawl.speed;
    const level = (v: number | undefined, warn: number, err: number) => (v === undefined ? 0 : v > err ? 2 : v > warn ? 1 : 0);
    const worst = Math.max(level(s.lcp, 2500, 4000), level(s.inp, 200, 500), level(s.cls, 0.1, 0.25));
    check(worst === 0, "speed", "Core Web Vitals goed", { rule: "speed", severity: worst === 2 ? "error" : "warning", title: "Core Web Vitals van de homepage onder de maat" });
  }
  if (pages.every((p) => !p.rules.some((r) => r.id === "viewport" && r.state !== "ok"))) passed.push({ category: "mobile", text: "Viewport ingesteld op alle pagina's" });
  if (!pages.some((p) => p.rules.some((r) => r.id === "mixed"))) passed.push({ category: "https", text: "Geen onveilige http-bronnen" });

  const rank = { error: 0, warning: 1 };
  const issues = [...site, ...grouped.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || b.paths.length - a.paths.length);
  const indexable = pages.filter((p) => p.state === "ok");
  const llmsText = crawl.llms?.status === 200 && !/<html/i.test(crawl.llms.body) ? crawl.llms.body : undefined;
  const llmsLinks = new Set([...(llmsText ?? "").matchAll(/\]\((\S+?)\)/g)].map((m) => (URL.canParse(m[1], crawl.site) ? pathOf(new URL(m[1], crawl.site).href) : "")));
  return {
    site: crawl.site,
    checkedAt: crawl.at,
    pages,
    issues,
    passed,
    robots: { found: !!robotsText, sitemaps: robots.sitemaps },
    sitemap: { found: crawl.sitemap.found, urls: crawl.sitemap.urls.length },
    llms: { found: !!llmsText, linked: indexable.filter((p) => llmsLinks.has(p.path)).length },
    bots,
    ...(crawl.speed ? { speed: crawl.speed } : {}),
    ...(indexable.length ? { health: mean(indexable.map((p) => p.seo!)), geo: mean(indexable.map((p) => p.geo!)) } : {}),
  };
}
