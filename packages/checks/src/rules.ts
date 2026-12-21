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
  total?: number; // pages found, when there are more than were read
  speed?: FindSpeed | { error: string };
}

export type SourceOf = (path: string) => FindPage["source"];

// The problem's name on Techniek, the Issues page and in MCP, per failing rule id.
const TITLES: Record<string, string> = {
  "title-missing": "Title missing",
  "title-long": "Title longer than 60 characters",
  "title-short": "Title shorter than 30 characters",
  "description-missing": "Meta description missing",
  "description-long": "Meta description longer than 155 characters",
  "description-short": "Meta description shorter than 50 characters",
  h1: "Not exactly one H1 heading",
  alt: "Images without alt text",
  "links-out": "Fewer than 2 internal links in the text",
  "links-in": "Fewer than 2 internal links to the page",
  status: "Page returns an error code",
  "canonical-missing": "No canonical",
  "canonical-other": "Canonical points to another page",
  sitemap: "Missing from sitemap.xml",
  blocked: "Blocked in robots.txt",
  redirect: "Redirect chain",
  viewport: "No viewport set",
  mixed: "Insecure http resources on an https page",
  "ai-questions": "Headings are not questions",
  "ai-lists": "No lists",
  "ai-numbers": "Few concrete figures",
  "ai-sources": "No external sources",
  "ai-schema": "No structured data",
  "ai-faq": "FAQPage missing on an FAQ page",
  "ai-author": "Author or date missing",
  "schema-modified": "Article without dateModified",
  "ai-org": "No Organization schema on the homepage",
  "ai-article": "Articles without Article schema",
  "llms-missing": "No llms.txt",
  "llms-pages": "Pages missing from llms.txt",
};

const rule = (id: string, group: FindGroup, category: FindCategory, ok: boolean, okText: string, bad: { id?: string; state?: "warning" | "error"; text: string }): FindRule =>
  ok ? { id: id, group, category, state: "ok", text: okText } : { id: bad.id ?? id, group, category, state: bad.state ?? "warning", text: bad.text };

const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const same = (a: string, b: string) => {
  const [x, y] = [new URL(a), new URL(b)];
  return sameHost(x.hostname, y.hostname) && x.pathname.replace(/(.)\/$/, "$1") === y.pathname.replace(/(.)\/$/, "$1");
};
// Content heuristics: on the screen and in MCP, not on the Issues page (too much noise there).
// llms.txt is optional: its problems stay on the screen too.
const SCREEN_ONLY = new Set(["ai-questions", "ai-lists", "ai-numbers", "ai-sources", "ai-schema", "links-in", "links-out", "llms-missing", "llms-pages"]);
const ARTICLE = ["Article", "BlogPosting", "NewsArticle", "TechArticle"];
export const isFaqPath = (path: string) => /(^|\/)(faqs?|veelgestelde-vragen|frequently-asked-questions)(\/|$)/i.test(path);

// Rules for one indexable page. linksIn: other crawled pages that link here; inSitemap undefined: no sitemap.
export function pageRules(f: PageFacts, ctx: { url: string; path: string; hops: number; linksIn: number; inSitemap?: boolean; allowed: boolean }): FindRule[] {
  const t = f.title?.length ?? 0;
  const m = f.description?.length ?? 0;
  const questions = f.headings.filter((h) => h.endsWith("?")).length;
  const rules: FindRule[] = [
    !f.title
      ? rule("title", "seo", "meta", false, "", { id: "title-missing", state: "error", text: "Title missing" })
      : rule("title", "seo", "meta", t >= 30 && t <= 60, `Title ${t} characters`, { id: t > 60 ? "title-long" : "title-short", text: `Title ${t} characters` }),
    !f.description
      ? rule("description", "seo", "meta", false, "", { id: "description-missing", state: "error", text: "Meta description missing" })
      : rule("description", "seo", "meta", m >= 50 && m <= 155, `Meta description ${m} characters`, { id: m > 155 ? "description-long" : "description-short", text: `Meta description ${m} characters` }),
    rule("h1", "seo", "meta", f.h1 === 1, "One H1 heading", { state: "error", text: f.h1 ? `${f.h1} H1 headings` : "No H1 heading" }),
    ...(f.images ? [rule("alt", "seo", "img", !f.imagesWithoutAlt, `Alt text on all ${plural(f.images, "image", "images")}`, { text: `Alt text on ${f.images - f.imagesWithoutAlt} of ${f.images} images` })] : []),
    rule("links-out", "seo", "links", f.internal.length >= 2, `${plural(f.internal.length, "internal link", "internal links")} in the text`, { text: `${plural(f.internal.length, "internal link", "internal links")} in the text` }),
    ...(ctx.path === "/" ? [] : [rule("links-in", "seo", "links", ctx.linksIn >= 2, `${plural(ctx.linksIn, "page links", "pages link")} here`, { text: `${plural(ctx.linksIn, "page links", "pages link")} here` })]),
    !f.canonical
      ? rule("canonical", "tech", "canonical", false, "", { id: "canonical-missing", text: "No canonical" })
      : rule("canonical", "tech", "canonical", same(f.canonical, ctx.url), "Canonical is correct", { id: "canonical-other", state: "error", text: `Canonical points to ${sameHost(new URL(f.canonical).hostname, new URL(ctx.url).hostname) ? new URL(f.canonical).pathname : f.canonical}` }),
    ...(ctx.inSitemap === undefined ? [] : [rule("sitemap", "tech", "sitemap", ctx.inSitemap, "In sitemap.xml", { text: "Missing from sitemap.xml" })]),
    rule("blocked", "tech", "robots", ctx.allowed, "Allowed in robots.txt", { state: "error", text: "Blocked in robots.txt" }),
    ...(ctx.hops >= 2 ? [rule("redirect", "tech", "redirect", false, "", { text: `Redirect chain of ${ctx.hops} steps` })] : []),
    rule("viewport", "tech", "mobile", f.viewport, "Viewport set", { text: "No viewport set" }),
    ...(f.insecure ? [rule("mixed", "tech", "https", false, "", { text: `${plural(f.insecure, "resource", "resources")} over http://` })] : []),
    rule("ai-questions", "ai", "content", questions > 0, "Headings as questions", { text: f.headings.length ? "Headings are not questions" : "No subheadings" }),
    rule("ai-lists", "ai", "content", f.lists, "Lists of steps or points", { text: "No lists" }),
    rule("ai-numbers", "ai", "content", f.numbers, "Concrete figures", { text: "Few concrete figures" }),
    rule("ai-sources", "ai", "content", f.external > 0, "External sources", { text: "No external sources" }),
    rule("ai-schema", "ai", "schema", f.schema.length > 0, "Structured data", { text: "No structured data" }),
    ...(questions >= 3 || isFaqPath(ctx.path) ? [rule("ai-faq", "ai", "schema", f.schema.includes("FAQPage"), "FAQ schema present", { state: "error", text: "No FAQ schema" })] : []),
    ...(f.article ? [rule("ai-author", "ai", "content", f.article.author && f.article.published, "Author and date", { text: !f.article.published ? "Date missing" : "Author missing" })] : []),
    ...(f.schema.some((s) => ARTICLE.includes(s)) && f.article && !f.article.modified ? [rule("schema-modified", "ai", "schema", false, "", { text: "Article without dateModified" })] : []),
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
  rule("kw-title", "seo", "meta", hasAll(p.title, kw), "Keyword in the title", { text: "Keyword not in the title" }),
  rule("kw-description", "seo", "meta", hasAll(p.description, kw), "Keyword in the meta description", { text: "Keyword not in the meta description" }),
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

// Issue titles from the current list: a report crawled before plan 0064 still holds the Dutch ones.
export const retitled = (r: FindabilityReport): FindabilityReport => ({ ...r, issues: r.issues.map((i) => (TITLES[i.rule] ? { ...i, title: TITLES[i.rule] } : i)) });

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
    if (!p.res) return { ...base, state: "error", rules: [{ id: "status", group: "tech", category: "index", state: "error", text: p.error ?? "No answer" }] };
    const to = sameHost(new URL(p.res.url).hostname, host) ? pathOf(p.res.url) : p.res.url;
    const chain = p.res.hops >= 2 ? [rule("redirect", "tech", "redirect", false, "", { text: `Redirect chain of ${p.res.hops} steps` })] : [];
    if (to !== p.path) return { ...base, state: "redirect", to, rules: chain };
    if (p.res.status !== 200) return { ...base, state: "error", rules: [{ id: "status", group: "tech", category: "index", state: "error", text: `Page returns ${p.res.status}` }] };
    const f = p.facts;
    if (!f) return { ...base, state: "noindex", rules: [] }; // not HTML: a feed, a file
    const head = { title: f.title, description: f.description };
    if (/noindex/i.test(`${f.robots ?? ""} ${p.res.headers["x-robots-tag"] ?? ""}`)) return { ...base, ...head, state: "noindex", rules: [{ id: "noindex", group: "tech", category: "index", state: "ok", text: "Excluded on purpose with noindex" }] };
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
  // AI signals of the site as a whole, as Signals for AI shows them (plan 0065): issues, so they can go to Claude.
  const indexable = pages.filter((p) => p.state === "ok");
  const llmsText = crawl.llms?.status === 200 && !/<html/i.test(crawl.llms.body) ? crawl.llms.body : undefined;
  const llmsLinks = new Set([...(llmsText ?? "").matchAll(/\]\((\S+?)\)/g)].map((m) => (URL.canParse(m[1], crawl.site) ? pathOf(new URL(m[1], crawl.site).href) : "")));
  const home = indexable.find((p) => p.path === "/");
  const articles = indexable.filter((p) => p.rules.some((x) => x.id === "ai-author"));
  const aiIssue = (rule: string, category: FindCategory, paths: string[]) =>
    grouped.set(`${rule}:warning`, { rule, category, severity: "warning", title: TITLES[rule], paths, ...(SCREEN_ONLY.has(rule) ? { screenOnly: true } : {}) });
  if (home && !home.schema.includes("Organization")) aiIssue("ai-org", "schema", ["/"]);
  const bare = articles.filter((p) => !p.schema.some((s) => ARTICLE.includes(s))).map((p) => p.path);
  if (bare.length) aiIssue("ai-article", "schema", bare);
  if (indexable.length && !llmsText) aiIssue("llms-missing", "robots", []);
  const unlinked = indexable.filter((p) => !llmsLinks.has(p.path)).map((p) => p.path);
  if (llmsText && unlinked.length) aiIssue("llms-pages", "robots", unlinked);
  for (const issue of grouped.values()) {
    const sources = issue.paths.map((p) => pages.find((x) => x.path === p)?.source);
    if (sources.length && sources.every((s) => s && s.file === sources[0]!.file)) Object.assign(issue, { file: sources[0]!.file }, sources[0]!.collection ? { cms: sources[0]!.collection } : {});
  }

  // The site as a whole.
  const site: FindIssue[] = [];
  const passed: FindabilityReport["passed"] = [];
  const check = (ok: boolean, category: FindCategory, okText: string, fail: Omit<FindIssue, "category" | "paths">) => (ok ? passed.push({ category, text: okText }) : site.push({ ...fail, category, paths: [] }));
  check(!!robotsText, "robots", "robots.txt reachable", { rule: "robots-missing", severity: "warning", title: "robots.txt not found" });
  if (robotsText) check(robots.sitemaps.length > 0, "robots", "Sitemap listed in robots.txt", { rule: "robots-sitemap", severity: "warning", title: "Sitemap not listed in robots.txt" });
  check(crawl.sitemap.found, "sitemap", "sitemap.xml found", { rule: "sitemap-missing", severity: "error", title: "No sitemap.xml" });
  if (otherHost) site.push({ rule: "sitemap-host", category: "sitemap", severity: "warning", title: `sitemap.xml only names ${otherHost}`, paths: [] });
  check(crawl.site.startsWith("https:"), "https", "Site over HTTPS", { rule: "https", severity: "error", title: "Site not over HTTPS" });
  if (crawl.http) check(crawl.http.url.startsWith("https:"), "https", "HTTP redirects to HTTPS", { rule: "http-redirect", severity: "warning", title: "HTTP does not redirect to HTTPS" });
  const bots = AI_BOTS.map((b) => ({ ...b, allowed: isAllowed(robots, b.name, "/") }));
  const blocked = bots.filter((b) => b.kind !== "training" && !b.allowed);
  check(!blocked.length, "robots", "AI search crawlers allowed", { rule: "ai-bots", severity: "warning", title: `AI search crawler blocked: ${blocked.map((b) => b.name).join(", ")}` });
  if (crawl.speed && !("error" in crawl.speed)) {
    const s = crawl.speed;
    const level = (v: number | undefined, warn: number, err: number) => (v === undefined ? 0 : v > err ? 2 : v > warn ? 1 : 0);
    const worst = Math.max(level(s.lcp, 2500, 4000), level(s.inp, 200, 500), level(s.cls, 0.1, 0.25));
    check(worst === 0, "speed", "Core Web Vitals good", { rule: "speed", severity: worst === 2 ? "error" : "warning", title: "Core Web Vitals of the home page below par" });
  }
  if (pages.every((p) => !p.rules.some((r) => r.id === "viewport" && r.state !== "ok"))) passed.push({ category: "mobile", text: "Viewport set on all pages" });
  if (!pages.some((p) => p.rules.some((r) => r.id === "mixed"))) passed.push({ category: "https", text: "No insecure http resources" });

  const rank = { error: 0, warning: 1 };
  const issues = [...site, ...grouped.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || b.paths.length - a.paths.length);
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
    ...(crawl.total ? { total: crawl.total } : {}),
    ...(indexable.length ? { health: mean(indexable.map((p) => p.seo!)), geo: mean(indexable.map((p) => p.geo!)) } : {}),
  };
}
