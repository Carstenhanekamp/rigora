import { describe, expect, it } from "vitest";
import { decode, scanHtml } from "./html.ts";
import { isAllowed, parseRobots } from "./robots.ts";
import { buildReport, isFaqPath, keywordRules, pageRules, retitled, score, type Crawl, type Fetched } from "./rules.ts";

const URL_ = "https://voorbeeld.nl/blog/eerste-post";
// A page that passes every rule; each test below breaks one thing.
const good = (over: { head?: string; main?: string; ld?: string } = {}) => `<!doctype html><html><head>
<title>${"Facturen automatisch versturen vanuit je portaal"}</title>
<meta name="description" content="Zo verstuur je elke maand 120 facturen zonder handwerk, in drie stappen en met een voorbeeld.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="https://voorbeeld.nl/blog/eerste-post">
${over.head ?? ""}
<script type="application/ld+json">${over.ld ?? '{"@context":"https://schema.org","@type":"BlogPosting","author":{"@type":"Person","name":"A"},"datePublished":"2026-01-01","dateModified":"2026-02-01"}'}</script>
</head><body><header><nav><a href="/">Home</a><a href="/prijzen">Prijzen</a></nav></header>
<main>${over.main ?? `<h1>Facturen versturen</h1><h2>Hoe werkt het?</h2><p>In 3 stappen.</p><ul><li>Een</li></ul>
<img src="/a.png" alt="Scherm"><a href="/prijzen">prijzen</a><a href="/contact">contact</a><a href="https://wet.example/btw">bron</a>`}</main>
<footer><a href="/privacy">Privacy</a></footer></body></html>`;

const ctx = { url: URL_, path: "/blog/eerste-post", hops: 0, linksIn: 3, inSitemap: true, allowed: true };
const failing = (html: string, c: Partial<typeof ctx> = {}) => pageRules(scanHtml(html, URL_), { ...ctx, ...c }).filter((r) => r.state !== "ok").map((r) => `${r.id}:${r.state}`);

describe("page rules, one HTML example each", () => {
  it("passes a good page", () => expect(failing(good())).toEqual([]));
  it("title missing, too long, too short", () => {
    expect(failing(good().replace(/<title>.*<\/title>/, ""))).toEqual(["title-missing:error"]);
    expect(failing(good().replace(/<title>.*<\/title>/, `<title>${"x".repeat(61)}</title>`))).toEqual(["title-long:warning"]);
    expect(failing(good().replace(/<title>.*<\/title>/, "<title>Kort &amp; goed</title>"))).toEqual(["title-short:warning"]);
  });
  it("meta description missing, too long, too short", () => {
    const desc = (d?: string) => good().replace(/<meta name="description"[^>]*>/, d === undefined ? "" : `<meta name="description" content="${d}">`);
    expect(failing(desc())).toEqual(["description-missing:error"]);
    expect(failing(desc("x".repeat(156)))).toEqual(["description-long:warning"]);
    expect(failing(desc("Te kort."))).toEqual(["description-short:warning"]);
  });
  it("not exactly one H1", () => expect(failing(good().replace("<h1>Facturen versturen</h1>", "<h1>A</h1><h1>B</h1>"))).toEqual(["h1:error"]));
  it("image without alt; an empty alt is a decorative image", () => {
    expect(failing(good().replace('alt="Scherm"', ""))).toEqual(["alt:warning"]);
    expect(failing(good().replace('alt="Scherm"', 'alt=""'))).toEqual([]);
  });
  it("internal links in the text; nav and footer do not count", () => expect(failing(good().replace('<a href="/contact">contact</a>', ""))).toEqual(["links-out:warning"]));
  it("links to the page from other pages", () => expect(failing(good(), { linksIn: 1 })).toEqual(["links-in:warning"]));
  it("canonical missing or pointing elsewhere", () => {
    expect(failing(good().replace(/<link rel="canonical"[^>]*>/, ""))).toEqual(["canonical-missing:warning"]);
    expect(failing(good().replace('href="https://voorbeeld.nl/blog/eerste-post"', 'href="/blog"'))).toEqual(["canonical-other:error"]);
  });
  it("sitemap, robots.txt and redirect chains come from the crawl", () => {
    expect(failing(good(), { inSitemap: false })).toEqual(["sitemap:warning"]);
    expect(failing(good(), { allowed: false })).toEqual(["blocked:error"]);
    expect(failing(good(), { hops: 2 })).toEqual(["redirect:warning"]);
  });
  it("viewport and http resources", () => {
    expect(failing(good().replace(/<meta name="viewport"[^>]*>/, ""))).toEqual(["viewport:warning"]);
    expect(failing(good().replace('src="/a.png"', 'src="http://cdn.example/a.png"'))).toEqual(["mixed:warning"]);
  });
  it("AI answers: questions, lists, numbers, sources", () => {
    expect(failing(good().replace("Hoe werkt het?", "Werking"))).toEqual(["ai-questions:warning"]);
    expect(failing(good().replace("<ul><li>Een</li></ul>", ""))).toEqual(["ai-lists:warning"]);
    expect(failing(good().replace("In 3 stappen.", "In stappen."))).toEqual(["ai-numbers:warning"]);
    expect(failing(good().replace('<a href="https://wet.example/btw">bron</a>', ""))).toEqual(["ai-sources:warning"]);
  });
  it("structured data, FAQPage, author and date, dateModified", () => {
    expect(failing(good({ ld: "{}" }))).toEqual(["ai-schema:warning"]);
    expect(failing(good(), { path: "/veelgestelde-vragen" })).toEqual(["ai-faq:error"]);
    expect(failing(good({ ld: '{"@graph":[{"@type":"WebPage"},{"@type":"FAQPage"}]}' }), { path: "/veelgestelde-vragen" })).toEqual([]);
    expect(failing(good({ ld: '{"@type":"Article","datePublished":"2026-01-01","dateModified":"2026-01-02"}' }))).toEqual(["ai-author:warning"]);
    expect(failing(good({ ld: '{"@type":"Article","author":"A","datePublished":"2026-01-01"}' }))).toEqual(["schema-modified:warning"]);
    // og:type article without Article data: author and date from the meta tags and <time>
    expect(failing(good({ ld: '{"@type":"WebPage"}', head: '<meta property="og:type" content="article"><meta name="author" content="A">', main: undefined }).replace("<p>In 3", "<time>1 jan</time><p>In 3"))).toEqual([]);
  });
  it("scores as on the board: 100 − 18 per error − 7 per warning", () => {
    expect(score(pageRules(scanHtml(good().replace(/<title>.*<\/title>/, ""), URL_), { ...ctx, linksIn: 0 }))).toBe(100 - 18 - 7);
  });
});

describe("robots.txt", () => {
  const robots = parseRobots("User-agent: *\nDisallow: /admin\nAllow: /admin/public$\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\nSitemap: https://voorbeeld.nl/sitemap.xml");
  it("reads groups, the longest match wins, and an own group replaces *", () => {
    expect(robots.sitemaps).toEqual(["https://voorbeeld.nl/sitemap.xml"]);
    expect(isAllowed(robots, "Googlebot", "/admin/x")).toBe(false);
    expect(isAllowed(robots, "Googlebot", "/admin/public")).toBe(true);
    expect(isAllowed(robots, "Googlebot", "/blog")).toBe(true);
    expect(isAllowed(robots, "ClaudeBot", "/blog")).toBe(false);
    expect(isAllowed(robots, "OAI-SearchBot", "/")).toBe(true);
  });
});

describe("report", () => {
  const res = (path: string, body: string, over: Partial<Fetched> = {}): Fetched => ({ status: 200, url: `https://voorbeeld.nl${path}`, hops: 0, headers: { "content-type": "text/html" }, body, ...over });
  const page = (path: string, body: string, over: Partial<Fetched> = {}) => ({ path, res: res(path, body, over) });
  const crawl: Crawl = {
    site: "https://voorbeeld.nl",
    at: 1,
    robots: res("/robots.txt", "User-agent: *\nAllow: /\nUser-agent: PerplexityBot\nDisallow: /\nUser-agent: GPTBot\nDisallow: /"),
    sitemap: { found: true, urls: ["https://voorbeeld.nl/", "https://voorbeeld.nl/blog/eerste-post"] },
    llms: res("/llms.txt", "# Voorbeeld\n- [Post](https://voorbeeld.nl/blog/eerste-post)"),
    http: res("/", "", { url: "https://voorbeeld.nl/" }),
    pages: [
      page("/", good().replace(/eerste-post"/, '"').replace(/<meta name="description"[^>]*>/, "")),
      page("/blog/eerste-post", good().replace(/<meta name="description"[^>]*>/, "")),
      page("/privacy", good({ head: '<meta name="robots" content="noindex">' })),
      page("/oud", "", { url: "https://voorbeeld.nl/nieuw", hops: 2 }),
      page("/weg", "niet gevonden", { status: 404 }),
    ],
    speed: { source: "lab", lcp: 3100, cls: 0.02 },
  };
  const r = buildReport(crawl, (p) => (p.startsWith("/blog/") ? { kind: "cms", file: "app/blog/[slug]/page.tsx", collection: "posts" } : { kind: "code", file: "app/page.tsx" }));

  it("groups problems over pages, site problems first among equals, errors first", () => {
    expect(r.pages.map((p) => [p.path, p.state])).toEqual([["/", "ok"], ["/blog/eerste-post", "ok"], ["/privacy", "noindex"], ["/oud", "redirect"], ["/weg", "error"]]);
    const desc = r.issues.find((i) => i.rule === "description-missing")!;
    expect(desc).toMatchObject({ severity: "error", paths: ["/", "/blog/eerste-post"] });
    expect(desc.file).toBeUndefined(); // two different files
    expect(r.issues.find((i) => i.rule === "status")).toMatchObject({ paths: ["/weg"], file: "app/page.tsx" });
    expect(r.issues.find((i) => i.rule === "ai-bots")).toMatchObject({ title: "AI search crawler blocked: PerplexityBot", severity: "warning" });
    expect(r.issues.find((i) => i.rule === "speed")).toMatchObject({ severity: "warning" });
    expect(r.issues.findIndex((i) => i.severity === "warning")).toBeGreaterThan(r.issues.findLastIndex((i) => i.severity === "error"));
  });
  it("training crawlers are shown but never a problem; llms.txt, health and GEO", () => {
    expect(r.bots.find((b) => b.name === "GPTBot")).toMatchObject({ allowed: false, kind: "training" });
    expect(r.llms).toEqual({ found: true, linked: 1 });
    expect(r.health).toBe(Math.round((r.pages[0].seo! + r.pages[1].seo!) / 2));
    expect(r.geo).toBeDefined();
    expect(r.passed.map((p) => p.text)).toContain("HTTP redirects to HTTPS");
  });
  it("AI signals of the site are issues: Organization on the homepage, Article schema, pages missing from llms.txt", () => {
    expect(r.issues.find((i) => i.rule === "ai-org")).toMatchObject({ paths: ["/"], file: "app/page.tsx", severity: "warning" });
    expect(r.issues.find((i) => i.rule === "ai-org")?.screenOnly).toBeUndefined();
    expect(r.issues.find((i) => i.rule === "llms-pages")).toMatchObject({ paths: ["/"], screenOnly: true });
    expect(r.issues.some((i) => i.rule === "ai-article" || i.rule === "llms-missing")).toBe(false); // both pages carry BlogPosting; llms.txt is there
    const org = buildReport({ ...crawl, llms: undefined, pages: [page("/", good({ ld: '{"@type":"Organization"}', head: '<meta property="og:type" content="article">' }))] });
    expect(org.issues.find((i) => i.rule === "ai-article")).toMatchObject({ paths: ["/"] });
    expect(org.issues.some((i) => i.rule === "ai-org")).toBe(false);
    expect(org.issues.find((i) => i.rule === "llms-missing")).toMatchObject({ paths: [], screenOnly: true });
  });
});

it("a sitemap and canonicals of another domain are named once, not as missing on every page", () => {
  const html = '<html><head><title>Een titel van ruim dertig tekens lang</title><link rel="canonical" href="https://ander.example/"></head><body><main><h1>x</h1></main></body></html>';
  const r = buildReport({
    site: "https://voorbeeld.nl",
    at: 1,
    sitemap: { found: true, urls: ["https://ander.example/"] },
    pages: [{ path: "/", res: { status: 200, url: "https://voorbeeld.nl/", hops: 0, headers: {}, body: html } }],
  });
  expect(r.issues.find((i) => i.rule === "sitemap-host")?.title).toBe("sitemap.xml only names ander.example");
  expect(r.issues.some((i) => i.rule === "sitemap")).toBe(false);
  expect(r.pages[0].rules.find((x) => x.id === "canonical-other")?.text).toBe("Canonical points to https://ander.example/");
});

describe("scanner edge cases", () => {
  it("an invalid character reference stays as written instead of throwing", () => {
    expect(decode("a &#xFFFFFFF; b &#1114112; &amp; &#x41;")).toBe("a &#xFFFFFFF; b &#1114112; & A");
    expect(scanHtml("<html><head><title>&#xFFFFFFF;</title></head></html>", URL_).title).toBe("&#xFFFFFFF;");
  });
  it('reads attributes with ">" inside quotes', () => {
    const f = scanHtml('<html><head><meta name="description" content="Meer > minder, dat is het idee van deze pagina hier"></head><body><main><img title="1 > 0" src="/a.png"><a title="x > y" href="/prijzen">p</a><h2 data-x="a>b">Hoe?</h2></main></body></html>', URL_);
    expect(f.description).toBe("Meer > minder, dat is het idee van deze pagina hier");
    expect(f.imagesWithoutAlt).toBe(1);
    expect(f.internal).toEqual(["/prijzen"]);
    expect(f.headings).toEqual(["Hoe?"]);
  });
  it("a FAQ page is a whole path segment, not any word with vragen in it", () => {
    expect(isFaqPath("/veelgestelde-vragen")).toBe(true);
    expect(isFaqPath("/support/faq")).toBe(true);
    expect(isFaqPath("/offerte-aanvragen")).toBe(false);
    expect(isFaqPath("/blog/faqtory")).toBe(false);
  });
  it("www and the bare domain are the same site", () => {
    expect(failing(good().replace('href="https://voorbeeld.nl/blog/eerste-post"', 'href="https://www.voorbeeld.nl/blog/eerste-post/"'))).toEqual([]);
  });
});

it("content heuristics are marked screen-only; the rest reach the Issues page", () => {
  const r = buildReport({ site: "https://voorbeeld.nl", at: 1, sitemap: { found: false, urls: [] }, pages: [{ path: "/a", res: { status: 200, url: "https://voorbeeld.nl/a", hops: 0, headers: {}, body: "<html><head></head><body><main><h1>x</h1></main></body></html>" } }] });
  expect(r.issues.filter((i) => i.screenOnly).map((i) => i.rule).sort()).toEqual(["ai-lists", "ai-numbers", "ai-questions", "ai-schema", "ai-sources", "links-in", "links-out", "llms-missing"]);
  expect(r.issues.find((i) => i.rule === "title-missing")?.screenOnly).toBeUndefined();
});

it("a focus keyword matches word by word, without case or accents", () => {
  const states = (kw: string) => keywordRules({ title: "Café-menu’s voor élke Zaak | Voorbeeld", description: "Zo maak je een menu." }, kw).map((r) => r.state);
  expect(states("cafe menu s")).toEqual(["ok", "warning"]);
  expect(states("Zaak voor elke")).toEqual(["ok", "warning"]);
  expect(states("menu")).toEqual(["ok", "ok"]);
  expect(states("menukaart")).toEqual(["warning", "warning"]);
  expect(keywordRules({}, "x").map((r) => r.state)).toEqual(["warning", "warning"]);
});

it("gives a report crawled with Dutch titles the English ones", () => {
  const issue = { rule: "status", category: "technical" as const, severity: "error" as const, paths: ["/a"] };
  const r = retitled({ issues: [{ ...issue, title: "Pagina geeft een foutcode" }, { ...issue, rule: "kw-x", title: "Eigen" }] } as never);
  expect(r.issues.map((i) => i.title)).toEqual(["Page returns an error code", "Eigen"]);
});
