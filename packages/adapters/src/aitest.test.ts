import { describe, expect, it } from "vitest";
import { AI_MODELS, askAi, judgeAnswer, type AiFetch } from "./aitest.ts";

const KEY = "nepsleutel".repeat(3); // obviously fake, and no literal for the secret scan
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stub = (res: () => Response | Promise<Response>) => {
  const asked: { url: string; init: RequestInit }[] = [];
  const http: AiFetch = async (url, init) => (asked.push({ url, init }), res());
  return { http, asked, body: () => JSON.parse(String(asked[0].init.body)), headers: () => asked[0].init.headers as Record<string, string> };
};

// Made-up answers in each provider's shape.
const responsesShape = {
  output: [
    { type: "web_search_call", status: "completed" },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: "Voorbeeld verkoopt gereedschap.",
          annotations: [
            { type: "url_citation", url: "https://www.voorbeeld.nl/hamers", title: "Hamers" },
            { type: "url_citation", url: "https://gids.example/top", title: "Top" },
          ],
        },
      ],
    },
  ],
};

describe("askAi", () => {
  it("asks OpenAI's Responses API with web search", async () => {
    const s = stub(() => json(responsesShape));
    const a = await askAi("openai", KEY, "Waar koop ik een hamer?", s.http);
    expect(s.asked[0].url).toBe("https://api.openai.com/v1/responses");
    expect(s.headers().authorization).toBe(`Bearer ${KEY}`);
    expect(s.body()).toMatchObject({ model: AI_MODELS.openai, input: "Waar koop ik een hamer?", tools: [{ type: "web_search" }] });
    expect(s.asked[0].init.redirect).toBe("manual");
    expect(a).toEqual({ text: "Voorbeeld verkoopt gereedschap.", hosts: ["www.voorbeeld.nl", "gids.example"] });
  });

  it("asks Gemini with Google Search grounding; a redirect URI counts as its title's domain", async () => {
    const s = stub(() =>
      json({
        candidates: [
          {
            content: { parts: [{ text: "Probeer " }, { text: "gids.example." }] },
            groundingMetadata: {
              groundingChunks: [{ web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "voorbeeld.nl" } }, { web: { uri: "https://gids.example/x", title: "Gids" } }],
            },
          },
        ],
      }),
    );
    const a = await askAi("gemini", KEY, "Vraag", s.http);
    expect(s.asked[0].url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${AI_MODELS.gemini}:generateContent`);
    expect(s.asked[0].url).not.toContain(KEY); // the key goes in a header
    expect(s.headers()["x-goog-api-key"]).toBe(KEY);
    expect(s.body()).toEqual({ contents: [{ parts: [{ text: "Vraag" }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 8000 } });
    expect(a).toEqual({ text: "Probeer gids.example.", hosts: ["voorbeeld.nl", "gids.example"] });
  });

  it("asks Perplexity's Agent API with Sonar and web search; without annotations only the results the text refers to as [n] count", async () => {
    const results = [{ id: 1, url: "https://winkel.example/a" }, { id: 2, url: "https://ongebruikt.example/" }, { id: 3, url: "https://voorbeeld.nl/" }];
    const s = stub(() => json({ output: [{ type: "search_results", results }, { type: "message", content: [{ type: "output_text", text: "Bij Voorbeeld [3] of elders [1][3]." }] }] }));
    const a = await askAi("perplexity", KEY, "Vraag", s.http);
    expect(s.asked[0].url).toBe("https://api.perplexity.ai/v1/agent");
    expect(s.headers().authorization).toBe(`Bearer ${KEY}`);
    expect(s.body()).toMatchObject({ model: "perplexity/sonar", input: "Vraag", tools: [{ type: "web_search" }] });
    expect(a).toEqual({ text: "Bij Voorbeeld [3] of elders [1][3].", hosts: ["winkel.example", "voorbeeld.nl"] });
    // Without ids, [n] is the 1-based position; without markers nothing is cited.
    const noIds = { output: [{ type: "search_results", results: [{ url: "https://a.example/" }, { url: "https://b.example/" }] }, { type: "message", content: [{ type: "output_text", text: "Zie [2]" }] }] };
    expect((await askAi("perplexity", KEY, "Vraag", stub(() => json(noIds)).http)).hosts).toEqual(["b.example"]);
    noIds.output[1].content![0].text = "Geen bronnen";
    expect((await askAi("perplexity", KEY, "Vraag", stub(() => json(noIds)).http)).hosts).toEqual([]);
  });

  it("asks Claude with the web search server tool; citations come from the text blocks", async () => {
    const s = stub(() =>
      json({
        content: [
          { type: "server_tool_use", name: "web_search", input: { query: "hamer" } },
          { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://ongebruikt.example/" }] },
          { type: "text", text: "Bij ", citations: [] },
          { type: "text", text: "Voorbeeld.", citations: [{ type: "web_search_result_location", url: "https://voorbeeld.nl/", cited_text: "…" }] },
        ],
        stop_reason: "end_turn",
      }),
    );
    const a = await askAi("anthropic", KEY, "Vraag", s.http);
    expect(s.asked[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(s.headers()).toMatchObject({ "x-api-key": KEY, "anthropic-version": "2026-10-21" });
    expect(s.body()).toMatchObject({ model: AI_MODELS.anthropic, messages: [{ role: "user", content: "Vraag" }], tools: [{ type: "web_search_20260318", name: "web_search" }] });
    expect(a).toEqual({ text: "Bij Voorbeeld.", hosts: ["voorbeeld.nl"] });
  });

  it("fails with a short error that never holds the key", async () => {
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => json({ error: { message: `Incorrect API key provided: ${KEY}` } }, 401), "Sleutel geweigerd"],
      [() => json({}, 429), "Limiet of tegoed bereikt"],
      [() => new Response(null, { status: 302, headers: { location: "https://elders.example" } }), "Stuurt door; niet gevolgd"],
      [() => json({}, 503), "Dienst gaf fout 503"],
      [() => Promise.reject(new TypeError(`fetch failed for ${KEY}`)), "Niet bereikbaar"],
      [() => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" })), "Geen antwoord binnen 60 s"],
      [() => new Response("niet json"), "Onleesbaar antwoord"],
      [() => new Response("x".repeat(2_000_100)), "Antwoord te groot"],
    ];
    const paused = await askAi("anthropic", KEY, "Vraag", stub(() => json({ content: [], stop_reason: "pause_turn" })).http).catch((e: Error) => e);
    expect((paused as Error).message).toBe("Antwoord onderbroken; probeer opnieuw");
    for (const [res, msg] of cases) {
      const error = await askAi("openai", KEY, "Vraag", stub(res).http).catch((e: Error) => e);
      expect((error as Error).message).toBe(msg);
      expect(String((error as Error).message)).not.toContain(KEY);
    }
  });
});

describe("judgeAnswer", () => {
  const site = "https://www.voorbeeld.nl";
  it("finds the host or brand as a whole word, in any case", () => {
    expect(judgeAnswer(site, "Kijk op VOORBEELD.NL", []).mentioned).toBe(true);
    expect(judgeAnswer(site, "Winkel Voorbeeld is goed", []).mentioned).toBe(true);
    expect(judgeAnswer(site, "www.voorbeeld.nl/hamers", []).mentioned).toBe(true);
    expect(judgeAnswer(site, "Twee voorbeelden: tegenvoorbeeld", []).mentioned).toBe(false);
    expect(judgeAnswer(site, "Bij ander.example", []).mentioned).toBe(false);
  });

  it("takes the brand from the registrable domain, and only when it has 4 characters or more", () => {
    expect(judgeAnswer("https://docs.voorbeeld.nl", "Lees de docs van Voorbeeld", []).mentioned).toBe(true);
    expect(judgeAnswer("https://docs.voorbeeld.nl", "Lees de docs", []).mentioned).toBe(false); // not the subdomain's label
    expect(judgeAnswer("https://nu.nl", "Het staat nu online", []).mentioned).toBe(false); // too short for a brand
    expect(judgeAnswer("https://nu.nl", "Lees het op NU.nl", []).mentioned).toBe(true); // the host still counts
    expect(judgeAnswer("https://winkel.co.uk", "Winkel heeft het", []).mentioned).toBe(true);
  });

  it("counts a source on the registrable domain (www and subdomains) as cited, and lists the other domains by count", () => {
    const j = judgeAnswer(site, "x", ["b.example", "www.a.example", "a.example", "blog.voorbeeld.nl"]);
    expect(j.cited).toBe(true);
    expect(j.others).toEqual(["a.example", "b.example"]);
    expect(judgeAnswer("https://docs.voorbeeld.nl", "x", ["voorbeeld.nl"]).cited).toBe(true);
    expect(judgeAnswer("https://voorbeeld.nl", "x", ["www.voorbeeld.nl"]).cited).toBe(true);
    expect(judgeAnswer(site, "x", ["voorbeeld.nl.example"]).cited).toBe(false);
    expect(judgeAnswer(site, "x", Array.from({ length: 8 }, (_, i) => `s${i}.example`)).others).toHaveLength(5);
  });

  it("cuts a long answer", () => {
    expect(judgeAnswer(site, "a".repeat(5000), []).text).toHaveLength(4001);
  });
});
