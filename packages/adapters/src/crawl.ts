import { sameHost, type Crawl, type Fetched } from "@rigora/checks";
import { lookup } from "node:dns/promises";
import type { FindSpeed } from "@rigora/protocol";

// Vindbaarheid (plan 0020): fetches the live site like a crawler. Only GET requests to the site and PageSpeed Insights.

export interface Web {
  get(url: string): Promise<Fetched>; // redirects followed, at most 5
  pagespeed(url: string): Promise<any>; // the PageSpeed Insights v5 answer
}

export const MAX_PAGES = 50;
export const MAX_BODY = 2_000_000;
const UA = "Mozilla/5.0 (compatible; Rigora)";

// Loopback, private, link-local and unique-local addresses: a redirect never goes there.
export function isPrivate(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

export type Lookup = (host: string) => Promise<string[]>;
const dnsLookup: Lookup = (host) => lookup(host, { all: true }).then((l) => l.map((a) => a.address));

// The body as text, up to max characters; the rest is never read.
export async function readCapped(r: Response, max = MAX_BODY): Promise<string> {
  if (!r.body) return "";
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  while (out.length < max) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    out += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return out.slice(0, max);
}

// pagespeedKey: the user's own key (Instellingen, plan 0027); without it Google's keyless quota applies.
export function liveWeb(resolve: Lookup = dnsLookup, pagespeedKey?: string): Web {
  // A name that does not resolve, or resolves to a private address anywhere, is never asked.
  const internal = (host: string) => resolve(host.replace(/^\[|\]$/g, "")).then((ips) => !ips.length || ips.some(isPrivate), () => true);
  return {
    async get(url) {
      // The starting address too: a configured site or production URL that points inside the network is refused.
      const start = new URL(url).hostname;
      if (await resolve(start.replace(/^\[|\]$/g, "")).then((ips) => ips.some(isPrivate), () => false)) throw new Error(`${start} points to an internal address`);
      let at = url;
      for (let hops = 0; ; hops++) {
        const r = await fetch(at, { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) });
        const location = r.headers.get("location");
        const next = location && URL.canParse(location, at) ? new URL(location, at) : undefined;
        // Redirects are followed on the same site only (www or not), never to a private address; otherwise the 3xx is the answer.
        const follow = r.status >= 300 && r.status < 400 && next && hops < 5 && /^https?:$/.test(next.protocol) && sameHost(next.hostname, new URL(url).hostname) && !(await internal(next.hostname));
        if (follow) {
          await r.body?.cancel(); // free the connection
          at = next!.href;
          continue;
        }
        const type = r.headers.get("content-type") ?? "";
        const body = /text|xml|json/i.test(type) || !type ? await readCapped(r) : (await r.body?.cancel(), "");
        return { status: r.status, url: next && r.status >= 300 && r.status < 400 ? next.href : at, hops, headers: Object.fromEntries(r.headers), body };
      }
    },
    async pagespeed(url) {
      // Keyless: Google allows a few requests a minute, enough for one page per crawl (decision 0021b).
      const api = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=${encodeURIComponent(url)}${pagespeedKey ? `&key=${encodeURIComponent(pagespeedKey)}` : ""}`;
      const r = await fetch(api, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(r.status === 429 ? "PageSpeed Insights: too many requests, try later" : `PageSpeed Insights returned ${r.status}`);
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
// speed: also send the home page's address to PageSpeed Insights; only on the user's click (plan 0020).
export async function crawlSite(site: string, paths: string[], web: Web = liveWeb(), now = Date.now(), speed = false): Promise<Crawl> {
  const home = `${site}/`;
  const host = new URL(site).hostname;
  // A site that answers nothing at all: offline or the wrong address; say so instead of reporting every page broken.
  const first = await web.get(home).catch((e) => e as Error);
  if (first instanceof Error) throw new Error(`${site} is not reachable: ${first.message}`);
  const measured = speed ? web.pagespeed(home).then(speedOf, (e) => ({ error: (e as Error).message })) : undefined;
  const [robots, llms, http] = (await Promise.allSettled([web.get(`${site}/robots.txt`), web.get(`${site}/llms.txt`), site.startsWith("https:") ? web.get(home.replace(/^https:/, "http:")) : Promise.reject()])).map(ok);

  const onSite = (u: string) => URL.canParse(u) && /^https?:$/.test(new URL(u).protocol) && sameHost(new URL(u).hostname, host);
  const named = robots?.status === 200 ? [...robots.body.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]).filter(onSite) : [];
  const urls: string[] = [];
  let found = false;
  for (const at of (named.length ? named : [`${site}/sitemap.xml`]).slice(0, 3)) {
    const r = await web.get(at).catch(() => undefined);
    if (r?.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(r.body)) continue;
    found = true;
    if (/<sitemapindex\b/i.test(r.body)) {
      for (const child of locs(r.body).filter(onSite).slice(0, 5)) {
        const c = await web.get(child).catch(() => undefined);
        if (c?.status === 200) urls.push(...locs(c.body));
      }
    } else urls.push(...locs(r.body));
  }

  const fromSitemap = urls.filter(onSite).map((u) => new URL(u).pathname.replace(/(.)\/$/, "$1"));
  const known = [...new Set(["/", ...paths, ...fromSitemap])];
  const list = known.slice(0, MAX_PAGES);
  const pages = await pool(list, async (path) => {
    if (path === "/") return { path, res: first };
    try {
      return { path, res: await web.get(site + path) };
    } catch (e) {
      return { path, error: (e as Error).message };
    }
  });
  return { site, at: now, robots, llms, http, sitemap: { found, urls }, pages, ...(known.length > list.length ? { total: known.length } : {}), ...(measured ? { speed: await measured } : {}) };
}
