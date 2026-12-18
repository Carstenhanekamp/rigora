import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Web } from "@rigora/adapters";
import { buildIssues, updateConfig, withIgnored } from "@rigora/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { bingLine, cleanQuestions, cleanSites, currentReport, FIND_TTL, formatFindability, isFindStale, readFindability, readFindabilityReports, refreshFindability, setKeyword, setQuestions, setSites, sourcesOf, testAi, type AskAi } from "./findability.ts";
import { createMcpServer } from "./index.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-find-cache-"));
// The live web in the MCP test asks no DNS server: every name is a public test address.
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "192.0.2.1", family: 4 }] }));
// rigora_findability reads the Bing key from the keychain: never the real one in tests.
vi.mock("@rigora/adapters", async (original) => ({ ...(await original<typeof import("@rigora/adapters")>()), readKeychain: async () => undefined }));
afterEach(() => (vi.unstubAllGlobals(), vi.useRealTimers()));

const page = (title: string, extra = "") =>
  `<html><head><title>${title}</title><link rel="canonical" href="https://voorbeeld.nl/"><meta name="viewport" content="width=device-width"></head><body><main><h1>${title}</h1>${extra}</main></body></html>`;
const files: Record<string, string> = {
  "https://voorbeeld.nl/": page("Voorbeeld, een winkel voor gereedschap en hout"),
  "https://voorbeeld.nl/robots.txt": "User-agent: *\nAllow: /",
  "https://voorbeeld.nl/sitemap.xml": "<urlset><url><loc>https://voorbeeld.nl/</loc></url><url><loc>https://voorbeeld.nl/blog/hamer</loc></url></urlset>",
  "https://voorbeeld.nl/blog/hamer": page("Hamer"),
};
let psiCalls = 0;
const web: Web = {
  get: async (url) => {
    if (url.startsWith("https://dood.example")) throw new Error("ENOTFOUND");
    return { status: files[url] ? 200 : 404, url, hops: 0, headers: { "content-type": "text/html" }, body: files[url] ?? "" };
  },
  pagespeed: async () => (psiCalls++, Promise.reject(new Error("offline"))),
};
const routes = [
  { path: "/", kind: "page" as const, file: "app/page.tsx", collections: [] },
  { path: "/blog/[slug]", kind: "page" as const, file: "app/blog/[slug]/page.tsx", collections: ["posts"] },
  { path: "/blog", kind: "layout" as const, file: "app/blog/layout.tsx", collections: [] },
];

it("finds the site from Hosting or Domeinen, crawls, caches and answers in short lines", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-find-"));
  expect(formatFindability(await readFindability(root))).toMatch(/^No site address/);
  // The first domain does not answer: the next one that serves HTML is the site.
  await updateConfig(root, "domains", () => ["dood.example", "Voorbeeld.nl"]);
  const before = await readFindability(root);
  expect(before.site).toBe("https://dood.example");
  expect(isFindStale(before)).toBe(true);

  const auto = await refreshFindability(root, routes, web);
  expect(auto.site).toBe("https://voorbeeld.nl");
  expect(psiCalls).toBe(0); // automatic: nothing to PageSpeed Insights
  expect(formatFindability(auto)).toContain("Speed: not measured");
  expect((await readFindability(root)).site).toBe("https://voorbeeld.nl"); // the crawl's choice sticks

  const o = await refreshFindability(root, routes, web, true);
  expect(psiCalls).toBe(1);
  expect(isFindStale(await readFindability(root))).toBe(false);
  const r = o.report!;
  expect(r.pages.map((p) => [p.path, p.source?.kind])).toEqual([["/", "code"], ["/blog/hamer", "cms"]]);
  expect(r.issues.find((i) => i.rule === "description-missing")).toMatchObject({ paths: ["/", "/blog/hamer"] });
  expect(r.issues.find((i) => i.rule === "canonical-other")).toMatchObject({ paths: ["/blog/hamer"], file: "app/blog/[slug]/page.tsx", cms: "posts" });

  const text = formatFindability(o);
  expect(text.split("\n")[0]).toMatch(/^https:\/\/voorbeeld\.nl · 2 pages crawled, 2 indexable · health \d+\/100/);
  expect(text).toContain("error    Canonical points to another page  /blog/hamer  CMS: posts (app/blog/[slug]/page.tsx)");
  expect(text).toContain("Speed: offline");
  expect(text.split("\n").length).toBeLessThan(30);
  expect(formatFindability(o, "/blog/hamer")).toMatch(/^\/blog\/hamer · SEO \d+ · GEO \d+ · CMS posts, app\/blog\/\[slug\]\/page.tsx/);

  // The production address on Hosting wins over the domain.
  await updateConfig(root, "environments", () => [{ kind: "production", target: "vercel", url: "https://www.voorbeeld.nl/" }]);
  expect((await readFindability(root)).site).toBe("https://www.voorbeeld.nl");
  const other = await readFindability(root);
  expect(isFindStale(other)).toBe(true); // the last crawl was of another address
  expect(currentReport(other)).toBeUndefined(); // and its issues are left out

  const issues = buildIssues([], null, [], [], [r]).filter((i) => i.source === "findability");
  expect(issues.some((i) => /^findability:(ai-(questions|lists|numbers|sources|schema)|links-|llms-)/.test(i.key))).toBe(false); // screen only
  expect(issues.some((i) => i.key === "findability:ai-org:warning")).toBe(true); // a site signal (plan 0065)
  expect(issues.find((i) => i.key === "findability:description-missing:error")).toMatchObject({ title: "Meta description missing (2 pages)", area: "findability", place: { url: "https://voorbeeld.nl" } });
});

it("static routes are crawled; a dynamic route without a collection is code", () => {
  const { paths, sourceOf } = sourcesOf([...routes, { path: "/[slug]", kind: "page", file: "app/[slug]/page.tsx", collections: [] }, { path: "/over", kind: "page", file: "app/over/page.tsx", collections: [] }]);
  expect(paths).toEqual(["/", "/over"]);
  expect(sourceOf("/over")).toEqual({ kind: "code", file: "app/over/page.tsx" });
  expect(sourceOf("/iets")).toEqual({ kind: "code", file: "app/[slug]/page.tsx" });
});

describe("several sites (plan 0025)", () => {
  it("validates: http(s) only, origin, no duplicates with or without www, at most 5", () => {
    expect(cleanSites(["voorbeeld.nl/blog?x=1", "https://www.Voorbeeld.nl/", "http://docs.voorbeeld.nl:8080/a"])).toEqual(["https://voorbeeld.nl", "http://docs.voorbeeld.nl:8080"]);
    expect(() => cleanSites(["ftp://voorbeeld.nl"])).toThrow("is not the address of a site");
    expect(() => cleanSites(["geen site"])).toThrow("is not the address of a site");
    expect(() => cleanSites([42])).toThrow("is not the address of a site");
    expect(() => cleanSites("https://voorbeeld.nl")).toThrow("Not a list of sites");
    expect(() => cleanSites(["a.nl", "b.nl", "c.nl", "d.nl", "e.nl", "f.nl"])).toThrow("At most 5 sites");
    expect(cleanSites(["a.nl", "b.nl", "c.nl", "d.nl", "e.nl", "www.a.nl"])).toHaveLength(5); // a duplicate does not count
  });

  it("keeps one report per site, reads issues of every site with the host first, and answers per site in MCP", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-sites-"));
    await updateConfig(root, "environments", () => [{ kind: "production", target: "vercel", url: "https://voorbeeld.nl" }]);
    // No list yet: the automatic choice, prefilled for the dialog.
    expect(await readFindability(root)).toMatchObject({ site: "https://voorbeeld.nl", sites: ["https://voorbeeld.nl"], custom: false });

    files["https://docs.voorbeeld.nl/"] = page("Docs");
    await setSites(root, ["https://voorbeeld.nl", "docs.voorbeeld.nl"]);
    // A hand-edited list is cleaned on reading.
    await updateConfig(root, "findability", (v) => ({ ...(v as object), sites: ["https://voorbeeld.nl", "docs.voorbeeld.nl", "WWW.voorbeeld.nl", "geen site", "a.nl", "b.nl", "c.nl", "d.nl"] }));
    const listed = await readFindability(root);
    expect(listed).toMatchObject({ site: "https://voorbeeld.nl", custom: true });
    expect(listed.sites).toEqual(["https://voorbeeld.nl", "https://docs.voorbeeld.nl", "https://a.nl", "https://b.nl", "https://c.nl"]);
    await setSites(root, ["https://voorbeeld.nl", "docs.voorbeeld.nl"]);

    await refreshFindability(root, routes, web, false, "docs.voorbeeld.nl");
    expect((await readFindability(root)).report).toBeUndefined(); // the first site has its own cache, still empty
    expect((await readFindability(root, "https://docs.voorbeeld.nl")).report?.site).toBe("https://docs.voorbeeld.nl");
    await refreshFindability(root, routes, web);
    expect((await readFindability(root)).report?.site).toBe("https://voorbeeld.nl");
    await expect(readFindability(root, "ander.example")).rejects.toThrow("is none of the sites");
    await expect(refreshFindability(root, routes, web, false, "ander.example")).rejects.toThrow("is none of the sites");

    const reports = await readFindabilityReports(root);
    expect(reports.map((r) => r.site)).toEqual(["https://voorbeeld.nl", "https://docs.voorbeeld.nl"]);
    const issues = buildIssues([], null, [], [], reports).filter((i) => i.source === "findability");
    expect(issues.find((i) => i.key === "findability:docs.voorbeeld.nl:description-missing:error")?.title).toBe("docs.voorbeeld.nl: Meta description missing");
    // The first site keeps the keys it had alone, so an issue ignored then stays ignored.
    expect(issues.find((i) => i.key === "findability:description-missing:error")?.title).toBe("voorbeeld.nl: Meta description missing (2 pages)");
    const before = withIgnored(buildIssues([], null, [], [], [reports[0]]), [{ key: "findability:description-missing:error", at: 1 }]);
    const after = withIgnored(buildIssues([], null, [], [], reports), [{ key: "findability:description-missing:error", at: 1 }]);
    expect(before.find((i) => i.key === "findability:description-missing:error")?.ignored).toBe(true);
    expect(after.find((i) => i.key === "findability:description-missing:error")?.ignored).toBe(true);
    expect(after.find((i) => i.key === "findability:docs.voorbeeld.nl:description-missing:error")?.ignored).toBe(false);

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(root, async () => undefined).connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    const ask = async (args: Record<string, unknown>) => ((await client.callTool({ name: "rigora_findability", arguments: args })) as { isError?: boolean; content: { text: string }[] });
    const first = (await ask({})).content[0].text.split("\n");
    expect(first.slice(0, 3)).toEqual([
      "2 sites; pick one with site:",
      expect.stringMatching(/^→ voorbeeld\.nl  health \d+ · GEO \d+ · \d+ errors, \d+ warnings · 0 min ago$/),
      expect.stringMatching(/^  docs\.voorbeeld\.nl  health/),
    ]);
    expect(first[4]).toMatch(/^https:\/\/voorbeeld\.nl · /);
    const docs = (await ask({ site: "docs.voorbeeld.nl" })).content[0].text.split("\n");
    expect(docs[2]).toMatch(/^→ docs\.voorbeeld\.nl/);
    expect(docs[4]).toMatch(/^https:\/\/docs\.voorbeeld\.nl · /);
    const wrong = await ask({ site: "ander.example" });
    expect(wrong.isError).toBe(true);
    await client.close();
  });

  it("reads a very long hand-edited list fast; an empty list is no list", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-long-"));
    await updateConfig(root, "domains", () => ["voorbeeld.nl"]);
    await updateConfig(root, "findability", () => ({ sites: [] }));
    expect(await readFindability(root)).toMatchObject({ site: "https://voorbeeld.nl", custom: false });
    await updateConfig(root, "findability", () => ({ sites: Array.from({ length: 20_000 }, (_, i) => `site${i % 3}.nl`) }));
    const start = performance.now();
    expect((await readFindability(root)).sites).toEqual(["https://site0.nl", "https://site1.nl", "https://site2.nl"]);
    expect(performance.now() - start).toBeLessThan(500);
    expect(() => cleanSites(Array.from({ length: 20_000 }, () => "a.nl"))).toThrow("At most 5 sites");
  });

  it("names the host of every site once two are set, even when only the second has a report", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-second-"));
    await setSites(root, ["https://voorbeeld.nl", "docs.voorbeeld.nl"]);
    await refreshFindability(root, routes, web, false, "docs.voorbeeld.nl");
    const reports = await readFindabilityReports(root);
    expect(reports.map((r) => r.site)).toEqual(["https://docs.voorbeeld.nl"]);
    const issue = buildIssues([], null, [], [], reports).find((i) => i.source === "findability");
    expect(issue?.key).toMatch(/^findability:docs\.voorbeeld\.nl:/);
    expect(issue?.title).toMatch(/^docs\.voorbeeld\.nl: /);
  });

  it("keeps the report of a crawl that started later and finished first", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-race-"));
    await setSites(root, ["https://voorbeeld.nl"]);
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: Web = { ...web, get: async (url) => (await gate, web.get(url)) };
    const early = refreshFindability(root, routes, slow);
    await new Promise((r) => setTimeout(r, 5));
    const late = (await refreshFindability(root, routes, web)).report!.checkedAt;
    release();
    await early;
    expect((await readFindability(root)).report?.checkedAt).toBe(late);
  });

  it("MCP on a stale cache crawls only the asked site, without PageSpeed", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-mcp-"));
    files["https://docs.voorbeeld.nl/"] = page("Docs");
    await setSites(root, ["https://voorbeeld.nl", "docs.voorbeeld.nl"]);
    await refreshFindability(root, routes, web);
    await refreshFindability(root, routes, web, false, "docs.voorbeeld.nl");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * FIND_TTL);
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (asked.push(url), new Response(files[url] ?? "", { status: files[url] ? 200 : 404, headers: { "content-type": "text/html" } })));

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(root, async () => undefined).connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    const answer = (await client.callTool({ name: "rigora_findability", arguments: { site: "docs.voorbeeld.nl" } })) as { content: { text: string }[] };
    await client.close();
    expect(answer.content[0].text).toContain("https://docs.voorbeeld.nl · ");
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((u) => new URL(u).host === "docs.voorbeeld.nl")).toBe(true); // no other site, no PageSpeed Insights
    expect(isFindStale(await readFindability(root, "docs.voorbeeld.nl"), Date.now())).toBe(false);
    expect(isFindStale(await readFindability(root), Date.now())).toBe(true); // the first site was not crawled
  });
});

it("saves a focus keyword per site and page; its rules count in the score, not on the Issues page", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-find-kw-"));
  await updateConfig(root, "environments", () => [{ kind: "production", target: "vercel", url: "https://voorbeeld.nl" }]);
  await refreshFindability(root, routes, web);
  const before = (await readFindability(root)).report!.pages.find((p) => p.path === "/")!;
  const o = await setKeyword(root, "voorbeeld.nl", "/", "  Gereedschap   hout ");
  const home = o.report!.pages.find((p) => p.path === "/")!;
  expect(home.keyword).toBe("Gereedschap hout");
  expect(home.rules.filter((r) => r.id.startsWith("kw-")).map((r) => `${r.id}:${r.state}`)).toEqual(["kw-title:ok", "kw-description:warning"]);
  expect(home.seo).toBe(before.seo! - 7);
  expect(formatFindability(o, "/")).toContain("Focus keyword: Gereedschap hout");
  expect((await readFindabilityReports(root))[0].issues.some((i) => i.rule.startsWith("kw-"))).toBe(false);
  // Another page keeps its own; an empty one removes it.
  await setKeyword(root, undefined, "/blog/hamer", "hamer");
  const cleared = await setKeyword(root, "https://voorbeeld.nl", "/", "");
  expect(cleared.report!.pages.find((p) => p.path === "/")!.keyword).toBeUndefined();
  expect(cleared.report!.pages.find((p) => p.path === "/blog/hamer")!.keyword).toBe("hamer");
  await expect(setKeyword(root, undefined, "geen-pad", "x")).rejects.toThrow("Not the path of a page");
  await expect(setKeyword(root, undefined, "/blog/hamer", null)).rejects.toThrow("No keyword"); // never a silent delete
  await expect(setKeyword(root, undefined, "/", "x".repeat(101))).rejects.toThrow("at most 100");
  await expect(setKeyword(root, "ander.example", "/", "x")).rejects.toThrow("is none of the sites");
});

describe("AI test questions (decision 0031)", () => {
  it("cleans the list: text, at most 200 characters, at most 10, no empties or duplicates", () => {
    expect(cleanQuestions(["  Waar koop ik\n een hamer? ", "", "waar koop ik een hamer?", "Tweede"])).toEqual(["Waar koop ik een hamer?", "Tweede"]);
    expect(() => cleanQuestions("vraag")).toThrow("Not a list of questions");
    expect(() => cleanQuestions([1])).toThrow("A question is text");
    expect(() => cleanQuestions(["x".repeat(201)])).toThrow("at most 200");
    expect(() => cleanQuestions(Array.from({ length: 11 }, (_, i) => `Vraag ${i}`))).toThrow("At most 10");
  });

  it("asks every question to every provider with a key, two at a time, and keeps the last test per site", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-ai-"));
    await setSites(root, ["https://voorbeeld.nl", "https://docs.voorbeeld.nl"]);
    await expect(testAi(root, undefined, { openai: "sk-openai-12345678" }, 1000)).rejects.toThrow("No test questions");
    const o = await setQuestions(root, "voorbeeld.nl", ["Waar koop ik een hamer?", "Beste zaag?"]);
    expect(o.questions).toEqual(["Waar koop ik een hamer?", "Beste zaag?"]);
    expect((await readFindability(root, "docs.voorbeeld.nl")).questions).toBeUndefined(); // per site
    await expect(testAi(root, undefined, { openai: "" }, 1000)).rejects.toThrow("No keys");

    const keys = { openai: "sk-openai-12345678", anthropic: "sk-ant-12345678", gemini: 42 };
    let busy = 0;
    let most = 0;
    const progress: number[] = [];
    const ask: AskAi = async (provider, key, question) => {
      most = Math.max(most, ++busy);
      await new Promise((r) => setTimeout(r, 5));
      busy--;
      expect(key).toBe(keys[provider as "openai" | "anthropic"]);
      if (provider === "anthropic" && question === "Beste zaag?") throw new Error(`boom ${key}`);
      return provider === "openai" ? { text: "Bij Voorbeeld", hosts: ["www.voorbeeld.nl", "gids.example"] } : { text: "Elders", hosts: ["gids.example"] };
    };
    const tested = await testAi(root, "voorbeeld.nl", keys, 1000, (p) => progress.push(p.done), ask);
    expect(most).toBe(2);
    expect(progress).toEqual([1, 2, 3, 4]);
    const run = tested.aitest!;
    expect(run.providers).toEqual(["openai", "anthropic"]); // gemini's key was no string
    expect(run.results[0].answers).toEqual([
      { provider: "openai", mentioned: true, cited: true, others: ["gids.example"], text: "Bij Voorbeeld" },
      { provider: "anthropic", mentioned: false, cited: false, others: ["gids.example"], text: "Elders" },
    ]);
    expect(run.results[1].answers[1]).toEqual({ provider: "anthropic", error: "boom …" }); // the key never lands in the cache
    expect(formatFindability({ ...tested, report: undefined }, undefined, run.checkedAt)).not.toContain("AI answers"); // no crawl yet: only that
    // Read back from the cache; a removed question drops out of the counts.
    const after = await setQuestions(root, undefined, ["Beste zaag?"]);
    expect(after.aitest!.results.map((r) => r.question)).toEqual(["Beste zaag?"]);
    expect((await readFindability(root)).aitest!.checkedAt).toBe(run.checkedAt);
  });

  it("shows one MCP line with the last test", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-find-ai-mcp-"));
    await updateConfig(root, "environments", () => [{ kind: "production", target: "vercel", url: "https://voorbeeld.nl" }]);
    await refreshFindability(root, routes, web);
    await setQuestions(root, undefined, ["Vraag één", "Vraag twee"]);
    const o = await testAi(root, undefined, { openai: "sk-openai-12345678", perplexity: "pplx-12345678" }, 1000, undefined, async (p, _k, q) => ({ text: p === "openai" && q === "Vraag één" ? "voorbeeld.nl" : "niets", hosts: p === "perplexity" ? ["voorbeeld.nl"] : [] }));
    expect(formatFindability(o, undefined, o.aitest!.checkedAt)).toContain("AI answers to 2 test questions: mentioned in 1 of 4, cited in 2 (ChatGPT 1/2, Perplexity 0/2) · 0 min ago");
  });
});

it("adds one Bing line with clicks, impressions and the top 3 queries when a key is set", async () => {
  const fixtures = join(import.meta.dirname, "..", "..", "..", "fixtures", "bing");
  let calls = 0;
  const fetcher = (async (url: string) => (calls++, new Response(readFileSync(join(fixtures, `${new URL(url).pathname.split("/").pop()}.json`), "utf8")))) as typeof fetch;
  const o = { site: "https://voorbeeld.nl", sites: ["https://voorbeeld.nl"], custom: false };
  const asked: string[] = [];
  const keychain = async (name: string) => (asked.push(name), "sleutel-voor-test");
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 14), toFake: ["Date"] });
  const line = await bingLine(o.site, keychain, fetcher);
  expect(asked).toEqual(["api:bing"]);
  expect(calls).toBe(4);
  const report = { site: o.site, checkedAt: Date.now(), pages: [], issues: [], passed: [], robots: { found: true, sitemaps: [] }, sitemap: { found: true, urls: 1 }, llms: { found: false, linked: 0 }, bots: [] };
  const text = formatFindability({ ...o, report }, undefined, Date.now(), [], line);
  expect(text).toContain("Bing, last 28 days: 30 clicks, 800 impressions · top queries: gereedschap kopen (30), hamer (5), zaag (5)");
  expect(text).toContain("Search Console: not connected.");
  await bingLine(o.site, keychain, fetcher);
  expect(calls).toBe(4); // an hour from the cache
  expect(formatFindability({ ...o, report }, undefined, Date.now(), [], undefined)).toContain(process.platform === "win32" ? "Bing: not available in rigora mcp on Windows" : "Bing: no API key on this computer");
  const failed = await bingLine("https://ander.voorbeeld.nl", keychain, (async () => new Response(JSON.stringify({ ErrorCode: 3 }), { status: 400 })) as typeof fetch);
  expect(failed).toEqual({ state: "error", message: "Bing refused the API key" });
  expect(formatFindability({ ...o, report }, undefined, Date.now(), [], failed)).toContain("Bing: Bing refused the API key.");
  expect(await bingLine(o.site, async () => undefined, fetcher)).toBeUndefined();
});
