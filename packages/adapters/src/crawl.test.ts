import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Fetched } from "@rigora/checks";
import { afterEach, expect, it, vi } from "vitest";
import { crawlSite, isPrivate, liveWeb, MAX_BODY, MAX_PAGES, speedOf, type Web } from "./crawl.ts";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "findability", name), "utf8"));

// Recorded answers of a small site: robots.txt names a sitemap index with one child sitemap.
function fakeWeb(files: Record<string, string | Partial<Fetched>>, psi: unknown = fixture("pagespeed-lab.json")): Web & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    pagespeed: async (url) => (asked.push(`psi:${url}`), psi),
    get: async (url) => {
      asked.push(url);
      const f = files[url];
      if (f === undefined) return { status: 404, url, hops: 0, headers: { "content-type": "text/html" }, body: "Not found" };
      return typeof f === "string" ? { status: 200, url, hops: 0, headers: { "content-type": "text/html" }, body: f } : { status: 200, url, hops: 0, headers: {}, body: "", ...f };
    },
  };
}

it("reads robots.txt, a sitemap index, llms.txt and the pages from routes and sitemap", async () => {
  const web = fakeWeb({
    "https://voorbeeld.nl/robots.txt": "User-agent: *\nAllow: /\nSitemap: http://127.0.0.1/sitemap.xml\nSitemap: https://www.voorbeeld.nl/sitemap-index.xml",
    "https://www.voorbeeld.nl/sitemap-index.xml": "<sitemapindex><sitemap><loc>https://intern.example/s.xml</loc></sitemap><sitemap><loc>https://voorbeeld.nl/sitemap-0.xml</loc></sitemap></sitemapindex>",
    "https://voorbeeld.nl/sitemap-0.xml": "<urlset><url><loc>https://voorbeeld.nl/</loc></url><url><loc>https://voorbeeld.nl/blog/a/</loc></url><url><loc>https://ander.example/x</loc></url></urlset>",
    "https://voorbeeld.nl/": "<html></html>",
    "http://voorbeeld.nl/": { url: "https://voorbeeld.nl/", hops: 1 },
    "https://voorbeeld.nl/over": "<html></html>",
    "https://voorbeeld.nl/blog/a": "<html></html>",
  });
  const c = await crawlSite("https://voorbeeld.nl", ["/over"], web, 5, true);
  expect(c.sitemap).toEqual({ found: true, urls: ["https://voorbeeld.nl/", "https://voorbeeld.nl/blog/a/", "https://ander.example/x"] });
  expect(c.pages.map((p) => [p.path, p.res?.status])).toEqual([["/", 200], ["/over", 200], ["/blog/a", 200]]);
  expect(c.llms?.status).toBe(404);
  expect(c.http?.url).toBe("https://voorbeeld.nl/");
  expect(c.speed).toEqual({ source: "lab", lcp: 2412.5, cls: 0.061 });
  expect(web.asked.filter((u) => u === "https://voorbeeld.nl/")).toHaveLength(1); // the home page is fetched once
  // Sitemaps on other hosts are never fetched; PageSpeed only after the home page answered.
  expect(web.asked.some((u) => u.includes("127.0.0.1") || u.includes("intern.example"))).toBe(false);
  expect(web.asked.indexOf("psi:https://voorbeeld.nl/")).toBeGreaterThan(web.asked.indexOf("https://voorbeeld.nl/"));
});

it("sends nothing to PageSpeed Insights on an automatic crawl", async () => {
  const web = fakeWeb({ "https://voorbeeld.nl/": "<html></html>" });
  const c = await crawlSite("https://voorbeeld.nl", [], web);
  expect(web.asked.some((u) => u.startsWith("psi:"))).toBe(false);
  expect(c.speed).toBeUndefined();
});

it("caps the pages, keeps a failed PageSpeed as unknown, and stops when the site does not answer", async () => {
  const many = Array.from({ length: 80 }, (_, i) => `/p${i}`);
  const web = fakeWeb({});
  web.pagespeed = async () => Promise.reject(new Error("PageSpeed Insights: te veel verzoeken, probeer het later"));
  const c = await crawlSite("https://voorbeeld.nl", many, web, 1, true);
  expect(c.pages).toHaveLength(MAX_PAGES);
  expect(c.sitemap.found).toBe(false);
  expect(c.speed).toEqual({ error: "PageSpeed Insights: te veel verzoeken, probeer het later" });
  const psi = vi.fn();
  const offline: Web = { get: () => Promise.reject(new Error("getaddrinfo ENOTFOUND")), pagespeed: psi };
  await expect(crawlSite("https://voorbeeld.nl", [], offline, 1, true)).rejects.toThrow("niet bereikbaar");
  expect(psi).not.toHaveBeenCalled();
});

it("takes field data over the lab run", () => {
  expect(speedOf(fixture("pagespeed-field.json"))).toEqual({ source: "field", lcp: 2400, inp: 160, cls: 0.06 });
});

afterEach(() => vi.unstubAllGlobals());

const redirect = (location: string) => new Response(null, { status: 301, headers: { location } });
const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });

it("follows redirects on the same site only, never to a private address, and caps the body", async () => {
  const fetch = vi.fn(async (url: string) =>
    url === "https://voorbeeld.nl/a" ? redirect("https://www.voorbeeld.nl/a/") : url === "https://voorbeeld.nl/weg" ? redirect("https://ander.example/") : html("x".repeat(MAX_BODY + 10)),
  );
  vi.stubGlobal("fetch", fetch);
  const web = liveWeb(async () => ["192.0.2.1"]);
  expect(await web.get("https://voorbeeld.nl/a")).toMatchObject({ status: 200, url: "https://www.voorbeeld.nl/a/", hops: 1 });
  expect(await web.get("https://voorbeeld.nl/weg")).toMatchObject({ status: 301, url: "https://ander.example/", hops: 0 });
  expect(fetch).not.toHaveBeenCalledWith("https://ander.example/", expect.anything());
  expect((await web.get("https://voorbeeld.nl/a")).body.length).toBe(MAX_BODY);
  // The same site, but its www name resolves to a private address: not followed.
  const viaPrivate = liveWeb(async (host) => (host.startsWith("www.") ? ["127.0.0.1"] : ["192.0.2.1"]));
  fetch.mockImplementation(async (url: string) => (url === "https://voorbeeld.nl/b" ? redirect("https://www.voorbeeld.nl/b") : html("ok")));
  expect(await viaPrivate.get("https://voorbeeld.nl/b")).toMatchObject({ status: 301, hops: 0 });
});

it("never asks a starting address that points inside the network", async () => {
  const fetch = vi.fn(async () => html("ok"));
  vi.stubGlobal("fetch", fetch);
  for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "fe80::1"]) {
    await expect(liveWeb(async () => ["192.0.2.1", ip]).get("https://intern.voorbeeld.nl/")).rejects.toThrow("intern adres");
  }
  await expect(liveWeb().get("http://127.0.0.1:3000/")).rejects.toThrow("intern adres");
  await expect(liveWeb().get("http://[::1]/")).rejects.toThrow("intern adres");
  expect(fetch).not.toHaveBeenCalled();
});

it("knows private addresses", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"]) expect(isPrivate(ip), ip).toBe(true);
  for (const ip of ["192.0.2.1", "8.8.8.8", "172.32.0.1", "2606:4700::1"]) expect(isPrivate(ip), ip).toBe(false);
});

it("adds the user's own PageSpeed key only when one is given", async () => {
  const fetch = vi.fn(async (_url: string) => new Response("{}", { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  await liveWeb().pagespeed("https://voorbeeld.nl/");
  await liveWeb(undefined, "AIza k&y").pagespeed("https://voorbeeld.nl/");
  const [without, withKey] = fetch.mock.calls.map(([url]) => new URL(url));
  expect(without.searchParams.has("key")).toBe(false);
  expect(withKey.searchParams.get("key")).toBe("AIza k&y");
  expect(withKey.searchParams.get("url")).toBe("https://voorbeeld.nl/");
});
