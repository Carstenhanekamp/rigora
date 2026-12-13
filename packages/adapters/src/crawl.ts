import type { Crawl, Fetched } from "@rigora/checks";
import type { FindSpeed } from "@rigora/protocol";

// Vindbaarheid (plan 0020): fetches the live site like a crawler. Only GET requests to the site and PageSpeed Insights.

export interface Web {
  get(url: string): Promise<Fetched>; // redirects followed, at most 5
  pagespeed(url: string): Promise<any>; // the PageSpeed Insights v5 answer
}

export const MAX_PAGES = 50;
const MAX_BODY = 2_000_000;
const UA = "Mozilla/5.0 (compatible; Rigora)";

export function liveWeb(): Web {
  return {
    async get(url) {
      let at = url;
      for (let hops = 0; ; hops++) {
        const r = await fetch(at, { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) });
        const location = r.headers.get("location");
        if (r.status >= 300 && r.status < 400 && location && hops < 5) {
          await r.body?.cancel(); // free the connection
          at = new URL(location, at).href;
          continue;
        }
        const type = r.headers.get("content-type") ?? "";
        const body = /text|xml|json/i.test(type) || !type ? (await r.text()).slice(0, MAX_BODY) : (await r.body?.cancel(), "");
        return { status: r.status, url: at, hops, headers: Object.fromEntries(r.headers), body };
      }
    },
    async pagespeed(url) {
      // Keyless: Google allows a few requests a minute, enough for one page per crawl (decision 0021b).
      const api = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=${encodeURIComponent(url)}`;
      const r = await fetch(api, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(r.status === 429 ? "PageSpeed Insights: te veel verzoeken, probeer het later" : `PageSpeed Insights gaf ${r.status}`);
      return r.json();
    },
  };
}

// Field data from real visitors when Google has it, else the lab run of Lighthouse.
export function speedOf(psi: any): FindSpeed {
  const field = psi?.loadingExperience?.metrics;
  if (field?.LARGEST_CONTENTFUL_PAINT_MS)
    return {
      source: "field",
      lcp: field.LARGEST_CONTENTFUL_PAINT_MS.percentile,
      inp: field.INTERACTION_TO_NEXT_PAINT?.percentile,
      cls: field.CUMULATIVE_LAYOUT_SHIFT_SCORE ? field.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : undefined,
    };
  const audits = psi?.lighthouseResult?.audits ?? {};
  return { source: "lab", lcp: audits["largest-contentful-paint"]?.numericValue, cls: audits["cumulative-layout-shift"]?.numericValue };
}

const locs = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
const ok = (r: PromiseSettledResult<Fetched>) => (r.status === "fulfilled" ? r.value : undefined);

// Four at a time, in order.
async function pool<T, R>(items: T[], run: (item: T) => Promise<R>, size = 4): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await run(items[i]);
    }
  }));
  return out;
}

// paths: the static page routes from the index; the home page and the sitemap's pages are added.
export async function crawlSite(site: string, paths: string[], web: Web = liveWeb(), now = Date.now()): Promise<Crawl> {
  const home = `${site}/`;
  const speed = web.pagespeed(home).then(speedOf, (e) => ({ error: (e as Error).message }));
  const [robots, llms, http] = (await Promise.allSettled([web.get(`${site}/robots.txt`), web.get(`${site}/llms.txt`), site.startsWith("https:") ? web.get(home.replace(/^https:/, "http:")) : Promise.reject()])).map(ok);
  // A site that answers nothing at all: offline or the wrong address; say so instead of reporting every page broken.
  const first = await web.get(home).catch((e) => e as Error);
  if (first instanceof Error) throw new Error(`${site} is niet bereikbaar: ${first.message}`);

  const named = robots?.status === 200 ? [...robots.body.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]) : [];
  const urls: string[] = [];
  let found = false;
  for (const at of (named.length ? named : [`${site}/sitemap.xml`]).slice(0, 3)) {
    const r = await web.get(at).catch(() => undefined);
    if (r?.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(r.body)) continue;
    found = true;
    if (/<sitemapindex\b/i.test(r.body)) {
      for (const child of locs(r.body).slice(0, 5)) {
        const c = await web.get(child).catch(() => undefined);
        if (c?.status === 200) urls.push(...locs(c.body));
      }
    } else urls.push(...locs(r.body));
  }

  const host = new URL(site).hostname;
  const fromSitemap = urls.filter((u) => URL.canParse(u) && new URL(u).hostname === host).map((u) => new URL(u).pathname.replace(/(.)\/$/, "$1"));
  const list = [...new Set(["/", ...paths, ...fromSitemap])].slice(0, MAX_PAGES);
  const pages = await pool(list, async (path) => {
    if (path === "/") return { path, res: first };
    try {
      return { path, res: await web.get(site + path) };
    } catch (e) {
      return { path, error: (e as Error).message };
    }
  });
  return { site, at: now, robots, llms, http, sitemap: { found, urls }, pages, speed: await speed };
}
