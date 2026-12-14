import type { BingRow, BingStats } from "@rigora/protocol";
import { readCapped } from "./crawl.ts";
import { cleanValue } from "./visitors.ts";

// Bing Webmaster Tools (decision 0030): the user's own API key, GET requests only. Bing wants the key in the query
// string; it is never logged and never part of an error message. The API has no AI citation data.

const API = "https://ssl.bing.com/webmaster/api.svc/json/";
const DAY = 86_400_000;
export const BING_DAYS = 28;
export const BING_KEY = "api:bing"; // the keychain account, per computer; set on Instellingen

// Dutch for the screen; rigora_findability answers in English.
export const BING_ERRORS: Record<string, string> = {
  "Bing is niet bereikbaar": "Bing could not be reached",
  "Bing antwoordt niet": "Bing did not answer in time",
  "Bing weigert de API-sleutel": "Bing refused the API key",
  "Bing: te veel verzoeken, probeer het later": "Bing: too many requests, try later",
  "Bing gaf een onleesbaar antwoord": "Bing sent an unreadable answer",
  "Bing gaf een foutmelding": "Bing answered with an error",
};

class Unverified extends Error {}

// One API method; answers the list in `d` or throws a short Dutch message (Bing's ApiErrorCode where it sends one).
async function ask(fetcher: typeof fetch, method: string, key: string, siteUrl?: string): Promise<any[]> {
  const query = new URLSearchParams({ ...(siteUrl ? { siteUrl } : {}), apikey: key });
  const r = await fetcher(`${API}${method}?${query}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).catch((e: Error) => {
    throw new Error(e.name === "TimeoutError" || e.name === "AbortError" ? "Bing antwoordt niet" : "Bing is niet bereikbaar");
  });
  let body: any;
  try {
    body = JSON.parse(await readCapped(r));
  } catch {
    body = undefined;
  }
  const code = typeof body?.ErrorCode === "number" ? body.ErrorCode : undefined;
  if (code === 3 || code === 6 || code === 10 || r.status === 401 || r.status === 403) throw new Error("Bing weigert de API-sleutel"); // InvalidApiKey, UserBlocked, UserNotFound
  if (code === 4 || code === 5 || r.status === 429) throw new Error("Bing: te veel verzoeken, probeer het later"); // ThrottleUser, ThrottleHost
  if (code === 11 || code === 13 || code === 14) throw new Unverified(); // NotFound, NotAllowed, NotAuthorized: the site is not the key's
  if (!r.ok) throw new Error("Bing gaf een foutmelding"); // InvalidUrl, InvalidParameter, InternalError and the rest
  if (!Array.isArray(body?.d)) throw new Error("Bing gaf een onleesbaar antwoord");
  return body.d;
}

// "/Date(1316156400000-0700)/": milliseconds since 1970 UTC; the offset is only for display.
const msOf = (d: unknown) => Number(/\/Date\((-?\d+)/.exec(String(d))?.[1]);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

// Bing sends a row per query (or page) per week: sum clicks and impressions, weigh the position by impressions.
export function topRows(rows: any[], since: number, n = 10): BingRow[] {
  const by = new Map<string, { clicks: number; impressions: number; weighted: number; seen: number }>();
  for (const r of rows) {
    if (!(msOf(r?.Date) >= since)) continue;
    const value = cleanValue(r.Query); // queries come from anyone who searches
    if (!value) continue;
    const a = by.get(value) ?? { clicks: 0, impressions: 0, weighted: 0, seen: 0 };
    const impressions = num(r.Impressions);
    const position = num(r.AvgImpressionPosition); // Bing sends -1 when it has none
    a.clicks += num(r.Clicks);
    a.impressions += impressions;
    if (position) (a.weighted += position * impressions), (a.seen += impressions);
    by.set(value, a);
  }
  return [...by]
    .map(([value, a]) => ({ value, clicks: a.clicks, impressions: a.impressions, ...(a.seen ? { position: Math.round((a.weighted / a.seen) * 10) / 10 } : {}) }))
    .sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions)
    .slice(0, n);
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const urlOf = (s: unknown) => (typeof s === "string" && URL.canParse(s) ? new URL(s) : undefined);

// site: an origin such as https://voorbeeld.nl. The last 28 days of clicks and impressions, the top queries and pages.
export async function bingStats(site: string, key: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<BingStats> {
  const want = new URL(site);
  // Bing keeps the site as the user added it ("https://www.voorbeeld.nl/"); that exact string is the siteUrl.
  const mine = (await ask(fetcher, "GetUserSites", key)).filter((s) => {
    const u = urlOf(s?.Url);
    return u && u.pathname === "/" && bare(u.hostname) === bare(want.hostname) && s.IsVerified === true;
  });
  const entry = mine.find((s) => new URL(s.Url).origin === want.origin) ?? mine[0];
  if (!entry) return { state: "unverified", site };
  const since = now - BING_DAYS * DAY;
  try {
    const [traffic, queries, pages] = await Promise.all(["GetRankAndTrafficStats", "GetQueryStats", "GetPageStats"].map((m) => ask(fetcher, m, key, entry.Url)));
    const recent = traffic.filter((r) => msOf(r?.Date) >= since); // daily rows
    return {
      state: "ok",
      site,
      clicks: recent.reduce((n, r) => n + num(r.Clicks), 0),
      impressions: recent.reduce((n, r) => n + num(r.Impressions), 0),
      queries: topRows(queries, since),
      pages: topRows(pages, since),
    };
  } catch (e) {
    if (e instanceof Unverified) return { state: "unverified", site };
    throw e;
  }
}
