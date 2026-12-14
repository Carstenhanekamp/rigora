import { expect, it, vi } from "vitest";
import { API_KEYS, testKey, type KeyService } from "./keys.ts";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

it("asks each service once with the key where that service expects it", async () => {
  const seen: Record<string, [string, RequestInit]> = {};
  for (const service of Object.keys(API_KEYS) as KeyService[]) {
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => ((seen[service] = [String(url), init ?? {}]), json(200, {})));
    expect(await testKey(service, "  sk-test  ", http as typeof fetch)).toBe(true);
    expect(http).toHaveBeenCalledTimes(1);
  }
  const headers = (s: KeyService) => seen[s][1].headers as Record<string, string>;
  expect(new URL(seen.pagespeed[0]).searchParams.get("key")).toBe("sk-test");
  expect(new URL(seen.bing[0]).searchParams.get("apikey")).toBe("sk-test");
  expect(headers("openai").authorization).toBe("Bearer sk-test");
  expect(headers("gemini")["x-goog-api-key"]).toBe("sk-test");
  expect(headers("perplexity").authorization).toBe("Bearer sk-test");
  expect(JSON.parse(String(seen.perplexity[1].body))).toMatchObject({ max_output_tokens: 1 });
  expect(headers("anthropic")["x-api-key"]).toBe("sk-test");
});

it("answers a refused key, missing credit or a dead network in short Dutch, without the key", async () => {
  const answer = (r: Response | Error) => (async () => (r instanceof Error ? Promise.reject(r) : r)) as unknown as typeof fetch;
  await expect(testKey("openai", "sk-bad", answer(json(401, { error: { message: "Incorrect API key provided: sk-bad" } })))).rejects.toThrow("OpenAI weigert deze sleutel: Incorrect API key provided: …");
  await expect(testKey("gemini", "x", answer(json(400, { error: { message: "API key not valid. Please pass a valid API key." } })))).rejects.toThrow("Gemini weigert deze sleutel");
  await expect(testKey("bing", "x", answer(json(400, { ErrorCode: 3, Message: "ERROR!!! InvalidApiKey" })))).rejects.toThrow("Bing Webmaster Tools weigert deze sleutel");
  await expect(testKey("perplexity", "x", answer(json(402, {})))).rejects.toThrow("Perplexity: geen tegoed op dit account");
  await expect(testKey("anthropic", "x", answer(json(429, {})))).rejects.toThrow("te veel verzoeken of geen tegoed");
  await expect(testKey("pagespeed", "x", answer(json(500, {})))).rejects.toThrow("PageSpeed Insights gaf 500");
  await expect(testKey("openai", "x", answer(new Error("fetch failed")))).rejects.toThrow("OpenAI is niet bereikbaar");
  await expect(testKey("openai", "", answer(json(200, {})))).rejects.toThrow("geen geldige sleutel");
  await expect(testKey("toString", "x", answer(json(200, {})))).rejects.toThrow("Onbekende dienst");
});
