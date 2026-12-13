import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Web } from "@rigora/adapters";
import { buildIssues, updateConfig } from "@rigora/core";
import { expect, it } from "vitest";
import { currentReport, formatFindability, isFindStale, readFindability, refreshFindability, sourcesOf } from "./findability.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-find-cache-"));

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
  expect(text).toContain("error    Canonical wijst naar een andere pagina  /blog/hamer  CMS: posts (app/blog/[slug]/page.tsx)");
  expect(text).toContain("Speed: offline");
  expect(text.split("\n").length).toBeLessThan(30);
  expect(formatFindability(o, "/blog/hamer")).toMatch(/^\/blog\/hamer · SEO \d+ · GEO \d+ · CMS posts, app\/blog\/\[slug\]\/page.tsx/);

  // The production address on Hosting wins over the domain.
  await updateConfig(root, "environments", () => [{ kind: "production", target: "vercel", url: "https://www.voorbeeld.nl/" }]);
  expect((await readFindability(root)).site).toBe("https://www.voorbeeld.nl");
  const other = await readFindability(root);
  expect(isFindStale(other)).toBe(true); // the last crawl was of another address
  expect(currentReport(other)).toBeUndefined(); // and its issues are left out

  const issues = buildIssues([], null, [], [], r).filter((i) => i.source === "findability");
  expect(issues.some((i) => i.key.startsWith("findability:ai-") || i.key.startsWith("findability:links-"))).toBe(false); // screen only
  expect(issues.find((i) => i.key === "findability:description-missing:error")).toMatchObject({ title: "Meta-description ontbreekt (2 pagina's)", area: "findability", place: { url: "https://voorbeeld.nl" } });
});

it("static routes are crawled; a dynamic route without a collection is code", () => {
  const { paths, sourceOf } = sourcesOf([...routes, { path: "/[slug]", kind: "page", file: "app/[slug]/page.tsx", collections: [] }, { path: "/over", kind: "page", file: "app/over/page.tsx", collections: [] }]);
  expect(paths).toEqual(["/", "/over"]);
  expect(sourceOf("/over")).toEqual({ kind: "code", file: "app/over/page.tsx" });
  expect(sourceOf("/iets")).toEqual({ kind: "code", file: "app/[slug]/page.tsx" });
});
