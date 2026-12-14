// The user's own API keys (plan 0027, decision 0029): one per service, per computer, in the OS keychain under these names.
export const API_KEYS = {
  pagespeed: "api:pagespeed",
  bing: "api:bing",
  openai: "api:openai",
  gemini: "api:gemini",
  perplexity: "api:perplexity",
  anthropic: "api:anthropic",
} as const;
export type KeyService = keyof typeof API_KEYS;

const LABEL: Record<KeyService, string> = { pagespeed: "PageSpeed Insights", bing: "Bing Webmaster Tools", openai: "OpenAI", gemini: "Gemini", perplexity: "Perplexity", anthropic: "Anthropic" };

// One cheap request per service that only succeeds with a working key. Only Perplexity's costs anything (one output token).
function probe(service: KeyService, key: string): [string, RequestInit] {
  const q = encodeURIComponent(key);
  switch (service) {
    case "pagespeed":
      return [`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=${encodeURIComponent("https://example.com/")}&key=${q}`, {}];
    case "bing":
      return [`https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=${q}`, {}];
    case "openai":
      return ["https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${key}` } }];
    case "gemini":
      return ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key } }];
    case "perplexity":
      return ["https://api.perplexity.ai/v1/agent", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: "perplexity/sonar", input: "ok", max_output_tokens: 1 }) }];
    case "anthropic":
      return ["https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } }];
  }
}

// The service's own reason, short and without the key; never the whole body.
async function reason(r: Response, key: string): Promise<string> {
  const body: any = await r.json().catch(() => undefined);
  const text = body?.error?.message ?? body?.Message ?? body?.message ?? (typeof body?.error === "string" ? body.error : undefined) ?? body?.detail;
  return typeof text === "string" ? text.split(key).join("…").replace(/\s+/g, " ").trim().slice(0, 160) : "";
}

// Ok, or throws a short Dutch error. The key is never logged or echoed.
export async function testKey(service: string, key: string, http: typeof fetch = fetch): Promise<true> {
  if (!Object.hasOwn(API_KEYS, service)) throw new Error("Onbekende dienst");
  const s = service as KeyService;
  key = key.trim();
  if (!key || key.length > 500 || /\s/.test(key)) throw new Error("Dit is geen geldige sleutel");
  const [url, init] = probe(s, key);
  const r = await http(url, { ...init, signal: AbortSignal.timeout(s === "pagespeed" ? 90_000 : 20_000) }).catch(() => undefined);
  if (!r) throw new Error(`${LABEL[s]} is niet bereikbaar`);
  if (r.ok) return (await r.body?.cancel(), true);
  const why = await reason(r, key);
  const tail = why ? `: ${why}` : "";
  // Google and Bing answer 400 for an unknown key; the others 401 or 403.
  if (r.status === 401 || r.status === 403 || (r.status === 400 && /key/i.test(why))) throw new Error(`${LABEL[s]} weigert deze sleutel${tail}`);
  if (r.status === 402) throw new Error(`${LABEL[s]}: geen tegoed op dit account${tail}`);
  if (r.status === 429) throw new Error(`${LABEL[s]}: te veel verzoeken of geen tegoed${tail}`);
  throw new Error(`${LABEL[s]} gaf ${r.status}${tail}`);
}
