import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { bingStats } from "./bing.ts";

const fixtures = fileURLToPath(new URL("../../../fixtures/bing/", import.meta.url));
const KEY = "nepsleutel".repeat(3); // obviously fake, and no literal for the secret scan
const NOW = Date.UTC(2026, 11, 14);

// A fetch that answers from the recorded files and keeps the URLs asked.
function recorded(overrides: Record<string, () => Response> = {}) {
  const asked: URL[] = [];
  const fetcher = (async (url: string) => {
    const u = new URL(url);
    asked.push(u);
    const method = u.pathname.split("/").pop()!;
    return overrides[method]?.() ?? new Response(readFileSync(join(fixtures, `${method}.json`), "utf8"), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fetcher, asked };
}

it("sums the last 28 days, weighs positions by impressions and uses Bing's own site URL", async () => {
  const { fetcher, asked } = recorded();
  const s = await bingStats("https://voorbeeld.nl", KEY, fetcher, NOW);
  if (s.state !== "ok") throw new Error(s.state);
  expect([s.clicks, s.impressions]).toEqual([30, 800]); // the daily row before the 28 days is left out
  expect(s.queries).toEqual([
    { value: "gereedschap kopen", clicks: 30, impressions: 600, position: 4 }, // (3·400 + 6·200) / 600; the old week is left out
    { value: "hamer", clicks: 5, impressions: 100, position: 8 },
    { value: "zaag", clicks: 5, impressions: 50, position: 12 },
    { value: "houten plank", clicks: 0, impressions: 300 }, // Bing's -1: no position
  ]);
  expect(s.pages[0]).toEqual({ value: "https://www.voorbeeld.nl/", clicks: 25, impressions: 500, position: 2 });
  expect(asked.map((u) => u.origin + u.pathname)).toContain("https://ssl.bing.com/webmaster/api.svc/json/GetQueryStats");
  expect(asked.filter((u) => u.searchParams.has("siteUrl")).map((u) => u.searchParams.get("siteUrl"))).toEqual(Array(3).fill("https://www.voorbeeld.nl/"));
});

it("answers unverified for a site that is not in the account, not verified, or refused for it", async () => {
  expect(await bingStats("https://elders.example", KEY, recorded().fetcher, NOW)).toEqual({ state: "unverified", site: "https://elders.example" });
  expect((await bingStats("https://nieuw.voorbeeld.nl", KEY, recorded().fetcher, NOW)).state).toBe("unverified");
  const refused = recorded({ GetQueryStats: () => new Response(JSON.stringify({ ErrorCode: 14, Message: "NotAuthorized" }), { status: 400 }) });
  expect((await bingStats("https://voorbeeld.nl", KEY, refused.fetcher, NOW)).state).toBe("unverified");
});

it("fails in short words without the key", async () => {
  const cases: [() => Response | Promise<Response>, string][] = [
    [() => new Response(JSON.stringify({ ErrorCode: 3, Message: `ERROR!!! InvalidApiKey ${KEY}` }), { status: 400 }), "Bing refused the API key"],
    [() => new Response(JSON.stringify({ ErrorCode: 4, Message: "ThrottleUser" }), { status: 400 }), "Bing: too many requests, try later"],
    [() => new Response("<html>oops</html>", { status: 500 }), "Bing answered with an error"],
    [() => new Response("not json"), "Bing sent an unreadable answer"],
    [() => Promise.reject(new TypeError(`fetch failed for https://ssl.bing.com/?apikey=${KEY}`)), "Bing could not be reached"],
    [() => Promise.reject(Object.assign(new Error(`timeout ${KEY}`), { name: "TimeoutError" })), "Bing did not answer in time"],
  ];
  for (const [answer, message] of cases) {
    const error = await bingStats("https://voorbeeld.nl", KEY, (async () => answer()) as typeof fetch, NOW).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(message);
    expect(JSON.stringify(error) + (error as Error).message + (error as Error).stack).not.toContain(KEY);
  }
});
