import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Fetched } from "@rigora/checks";
import { expect, it } from "vitest";
import { crawlSite, MAX_PAGES, speedOf, type Web } from "./crawl.ts";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "findability", name), "utf8"));

// Recorded answers of a small site: robots.txt names a sitemap index with one child sitemap.
function fakeWeb(files: Record<string, string | Partial<Fetched>>, psi: unknown = fixture("pagespeed-lab.json")): Web & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    get: async (url) => {
      asked.push(url);
      const f = files[url];
      if (f === undefined) return { status: 404, url, hops: 0, headers: { "content-type": "text/html" }, body: "Not found" };
      return typeof f === "string" ? { status: 200, url, hops: 0, headers: { "content-type": "text/html" }, body: f } : { status: 200, url, hops: 0, headers: {}, body: "", ...f };
    },
    pagespeed: async () => psi,
  };
}

it("reads robots.txt, a sitemap index, llms.txt and the pages from routes and sitemap", async () => {
  const web = fakeWeb({
    "https://voorbeeld.nl/robots.txt": "User-agent: *\nAllow: /\nSitemap: https://voorbeeld.nl/sitemap-index.xml",
    "https://voorbeeld.nl/sitemap-index.xml": "<sitemapindex><sitemap><loc>https://voorbeeld.nl/sitemap-0.xml</loc></sitemap></sitemapindex>",
    "https://voorbeeld.nl/sitemap-0.xml": "<urlset><url><loc>https://voorbeeld.nl/</loc></url><url><loc>https://voorbeeld.nl/blog/a/</loc></url><url><loc>https://ander.example/x</loc></url></urlset>",
    "https://voorbeeld.nl/": "<html></html>",
    "http://voorbeeld.nl/": { url: "https://voorbeeld.nl/", hops: 1 },
    "https://voorbeeld.nl/over": "<html></html>",
    "https://voorbeeld.nl/blog/a": "<html></html>",
  });
  const c = await crawlSite("https://voorbeeld.nl", ["/over"], web, 5);
  expect(c.sitemap).toEqual({ found: true, urls: ["https://voorbeeld.nl/", "https://voorbeeld.nl/blog/a/", "https://ander.example/x"] });
  expect(c.pages.map((p) => [p.path, p.res?.status])).toEqual([["/", 200], ["/over", 200], ["/blog/a", 200]]);
  expect(c.llms?.status).toBe(404);
  expect(c.http?.url).toBe("https://voorbeeld.nl/");
  expect(c.speed).toEqual({ source: "lab", lcp: 2412.5, cls: 0.061 });
  expect(web.asked.filter((u) => u === "https://voorbeeld.nl/")).toHaveLength(1); // the home page is fetched once
});

it("caps the pages, keeps a failed PageSpeed as unknown, and stops when the site does not answer", async () => {
  const many = Array.from({ length: 80 }, (_, i) => `/p${i}`);
  const web = fakeWeb({});
  web.pagespeed = async () => Promise.reject(new Error("PageSpeed Insights: te veel verzoeken, probeer het later"));
  const c = await crawlSite("https://voorbeeld.nl", many, web);
  expect(c.pages).toHaveLength(MAX_PAGES);
  expect(c.sitemap.found).toBe(false);
  expect(c.speed).toEqual({ error: "PageSpeed Insights: te veel verzoeken, probeer het later" });
  const offline: Web = { get: () => Promise.reject(new Error("getaddrinfo ENOTFOUND")), pagespeed: () => Promise.reject(new Error("x")) };
  await expect(crawlSite("https://voorbeeld.nl", [], offline)).rejects.toThrow("niet bereikbaar");
});

it("takes field data over the lab run", () => {
  expect(speedOf(fixture("pagespeed-field.json"))).toEqual({ source: "field", lcp: 2400, inp: 160, cls: 0.06 });
});
