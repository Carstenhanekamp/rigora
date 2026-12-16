import type { AiAnswer, AiProvider } from "@rigora/protocol";
import { readCapped } from "./crawl.ts";
import { apexOf, domainOf } from "./domains.ts";

// AI test questions (decision 0031): one question to one provider, with web search on and the user's own key.

export const AI_PROVIDERS: AiProvider[] = ["openai", "gemini", "perplexity", "anthropic"];
// Small, cheap models with web search, checked against each provider's docs on 2026-12-14.
export const AI_MODELS: Record<AiProvider, string> = {
  openai: "gpt-6-luna",
  gemini: "gemini-3.5-flash-lite",
  perplexity: "perplexity/sonar",
  anthropic: "claude-haiku-5-5",
};

export type AiFetch = (url: string, init: RequestInit) => Promise<Response>;
const TIMEOUT = 60_000;
const MAX_BODY = 2_000_000;
export const MAX_ANSWER = 4000;

type Request = { url: string; headers: Record<string, string>; body: object };
const REQUESTS: Record<AiProvider, (key: string, question: string) => Request> = {
  // Responses API with the web search tool.
  openai: (key, question) => ({
    url: "https://api.openai.com/v1/responses",
    headers: { authorization: `Bearer ${key}` },
    body: { model: AI_MODELS.openai, input: question, tools: [{ type: "web_search" }], max_output_tokens: 8000 },
  }),
  // generateContent with Google Search grounding; the key in a header, never in the URL.
  gemini: (key, question) => ({
    url: `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODELS.gemini}:generateContent`,
    headers: { "x-goog-api-key": key },
    body: { contents: [{ parts: [{ text: question }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 8000 } },
  }),
  // Agent API: Sonar Chat Completions ended on 2026-09-27; Sonar stays available as perplexity/sonar with web_search.
  perplexity: (key, question) => ({
    url: "https://api.perplexity.ai/v1/agent",
    headers: { authorization: `Bearer ${key}` },
    body: { model: AI_MODELS.perplexity, input: question, tools: [{ type: "web_search" }], max_output_tokens: 4000 },
  }),
  // Messages API with the web search server tool; low effort keeps the cost down.
  anthropic: (key, question) => ({
    url: "https://api.anthropic.com/v1/messages",
    headers: { "x-api-key": key, "anthropic-version": "2026-10-21" },
    body: {
      model: AI_MODELS.anthropic,
      max_tokens: 8000,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: question }],
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }],
    },
  }),
};

type Json = Record<string, any>;
const list = (x: unknown): Json[] => (Array.isArray(x) ? x.filter((v) => v && typeof v === "object") : []);
const str = (x: unknown) => (typeof x === "string" ? x : "");
const hostOf = (url: unknown) => (URL.canParse(str(url)) ? new URL(str(url)).hostname.toLowerCase() : "");

// The answer text and the hosts of the cited sources, per provider's response shape.
export function parseAnswer(provider: AiProvider, body: Json): { text: string; hosts: string[] } {
  if (provider === "gemini") {
    const c = list(body.candidates)[0] ?? {};
    // A grounding URI is a vertexaisearch redirect; its title is the source's domain.
    const hosts = list(c.groundingMetadata?.groundingChunks).map((g) => {
      const h = hostOf(g.web?.uri);
      return h && h !== "vertexaisearch.cloud.google.com" ? h : (domainOf(str(g.web?.title)) ?? "");
    });
    return { text: list(c.content?.parts).map((p) => str(p.text)).join(""), hosts };
  }
  if (provider === "anthropic") {
    const blocks = list(body.content);
    const text = blocks.filter((b) => b.type === "text");
    const cited = text.flatMap((b) => list(b.citations)).map((x) => hostOf(x.url));
    const found = blocks.filter((b) => b.type === "web_search_tool_result").flatMap((b) => list(b.content)).map((x) => hostOf(x.url));
    return { text: text.map((b) => str(b.text)).join(""), hosts: cited.length ? cited : found };
  }
  // OpenAI and Perplexity share the Responses shape: message items with url_citation annotations.
  const parts = list(body.output).filter((o) => o.type === "message").flatMap((o) => list(o.content)).filter((p) => p.type === "output_text");
  const text = parts.map((p) => str(p.text)).join("");
  const cited = parts.flatMap((p) => list(p.annotations)).filter((a) => a.type === "url_citation").map((a) => hostOf(a.url));
  if (cited.length) return { text, hosts: cited };
  // Without annotations (Perplexity), only the search results the text refers to as [n] count: by id, else 1-based position.
  const results = list(body.output).filter((o) => o.type === "search_results").flatMap((o) => list(o.results));
  const refs = new Set([...text.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1])));
  const byId = results.some((r) => typeof r.id === "number");
  return { text, hosts: results.filter((r, i) => refs.has(byId ? r.id : i + 1)).map((r) => hostOf(r.url)) };
}

// Short Dutch errors for a cell; never the key, the URL or the provider's own message (which may quote the key).
const statusError = (s: number) =>
  s === 401 || s === 403 ? "Sleutel geweigerd" : s === 429 ? "Limiet of tegoed bereikt" : s >= 300 && s < 400 ? "Stuurt door; niet gevolgd" : s >= 500 ? `Dienst gaf fout ${s}` : `Verzoek geweigerd (${s})`;

export async function askAi(provider: AiProvider, key: string, question: string, http: AiFetch = fetch): Promise<{ text: string; hosts: string[] }> {
  const r = REQUESTS[provider](key, question);
  // No redirects: the key only goes to the provider's own address.
  const res = await http(r.url, { method: "POST", headers: { ...r.headers, "content-type": "application/json" }, body: JSON.stringify(r.body), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }).catch((e: Error) => {
    throw new Error(e.name === "TimeoutError" || e.name === "AbortError" ? "Geen antwoord binnen 60 s" : "Niet bereikbaar");
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(statusError(res.status));
  }
  const text = await readCapped(res, MAX_BODY + 1).catch(() => {
    throw new Error("Geen antwoord binnen 60 s");
  });
  if (text.length > MAX_BODY) throw new Error("Antwoord te groot");
  let body: Json;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("Onleesbaar antwoord");
  }
  // A long search turn can pause; continuing would cost a second request, so the cell says so instead.
  if (provider === "anthropic" && body?.stop_reason === "pause_turn") throw new Error("Antwoord onderbroken; probeer opnieuw");
  return parseAnswer(provider, body && typeof body === "object" ? body : {});
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, "iu");

// Mentioned: the text names the host, or the brand (the registrable domain's first label, 4 characters or more), as a whole word.
// Cited: a source on the site's registrable domain (www and other subdomains included).
export function judgeAnswer(site: string, text: string, hosts: string[]): Pick<AiAnswer, "mentioned" | "cited" | "others" | "text"> {
  const host = bare(new URL(site).hostname);
  const apex = apexOf(host);
  const brand = apex.split(".")[0];
  const ours = (h: string) => apexOf(h) === apex;
  const counts = new Map<string, number>();
  for (const h of hosts.map(bare).filter((h) => h && !ours(h))) counts.set(h, (counts.get(h) ?? 0) + 1);
  return {
    mentioned: word(host).test(text) || (brand.length >= 4 && word(brand).test(text)),
    cited: hosts.some((h) => h && ours(bare(h))),
    others: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([h]) => h),
    text: text.length > MAX_ANSWER ? `${text.slice(0, MAX_ANSWER)}…` : text,
  };
}
