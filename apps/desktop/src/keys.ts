import { invoke } from "@tauri-apps/api/core";

// The user's own API keys (plan 0027, decision 0029): per computer in the OS keychain, not per project.
// The keychain names are the same as API_KEYS in @rigora/adapters; the MCP server reads them there.
export type KeyId = "pagespeed" | "bing" | "openai" | "gemini" | "perplexity" | "anthropic";

export interface KeyService {
  id: KeyId;
  label: string;
  purpose: string; // what Rigora uses it for, one short line
  keychain: string;
  console: { name: string; url: string };
  steps: string[]; // checked against each console on 2026-12-14
  paid: boolean; // the service bills the user's own account
  group: "findability" | "ai";
}

export const KEY_SERVICES: KeyService[] = [
  {
    id: "pagespeed",
    label: "PageSpeed Insights",
    purpose: "Core Web Vitals meten op je eigen limiet",
    keychain: "api:pagespeed",
    console: { name: "Google Cloud", url: "https://console.cloud.google.com/apis/library/pagespeedonline.googleapis.com" },
    steps: [
      "Log in bij de Google Cloud-console met je Google-account.",
      "Kies bovenaan de projectkiezer en maak een nieuw project, bijvoorbeeld ‘Rigora’.",
      "Zoek in ‘APIs & Services’ › ‘Library’ de ‘PageSpeed Insights API’ en klik op ‘Enable’.",
      "Ga naar ‘APIs & Services’ › ‘Credentials’ en klik op ‘Create credentials’ › ‘API key’.",
      "Kies bij ‘API restrictions’ alleen de ‘PageSpeed Insights API’ en maak de sleutel aan.",
      "Kopieer de sleutel en plak hem hieronder.",
    ],
    paid: false,
    group: "findability",
  },
  {
    id: "bing",
    label: "Bing Webmaster Tools",
    purpose: "Klikken, vertoningen en zoektermen uit Bing",
    keychain: "api:bing",
    console: { name: "Bing Webmaster Tools", url: "https://www.bing.com/webmasters" },
    steps: [
      "Log in bij Bing Webmaster Tools met een Microsoft-, Google- of Facebook-account.",
      "Voeg je site toe en verifieer hem, of importeer hem uit Google Search Console.",
      "Klik rechtsboven op het tandwiel (‘Settings’) en open ‘API access’.",
      "Accepteer de eerste keer de voorwaarden en klik op ‘API Key’.",
      "Klik op ‘Generate API Key’, kopieer de sleutel en plak hem hieronder.",
    ],
    paid: false,
    group: "findability",
  },
  {
    id: "openai",
    label: "ChatGPT",
    purpose: "AI-testvragen aan de modellen van OpenAI",
    keychain: "api:openai",
    console: { name: "OpenAI Platform", url: "https://platform.openai.com/api-keys" },
    steps: [
      "Log in op het OpenAI Platform; de API wordt los van ChatGPT Plus betaald.",
      "Zet tegoed op je account bij ‘Settings’ › ‘Billing’.",
      "Open ‘API keys’ en klik op ‘Create new secret key’; de eerste keer vraagt OpenAI je telefoonnummer.",
      "Geef de sleutel een naam, bijvoorbeeld ‘Rigora’, en maak hem aan.",
      "Kopieer de sleutel meteen: hij wordt maar één keer getoond.",
    ],
    paid: true,
    group: "ai",
  },
  {
    id: "gemini",
    label: "Gemini",
    purpose: "AI-testvragen aan de modellen van Google",
    keychain: "api:gemini",
    console: { name: "Google AI Studio", url: "https://aistudio.google.com/apikey" },
    steps: [
      "Log in bij Google AI Studio met je Google-account.",
      "Klik op de pagina ‘API Keys’ op ‘Create API key’.",
      "Kies een Google Cloud-project of laat AI Studio er een maken.",
      "Kopieer de sleutel en plak hem hieronder. Zonder betaalgegevens geldt de gratis laag.",
    ],
    paid: false,
    group: "ai",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    purpose: "AI-testvragen aan Perplexity, met zoeken op het web",
    keychain: "api:perplexity",
    console: { name: "Perplexity API", url: "https://console.perplexity.ai" },
    steps: [
      "Log in op de API-console van Perplexity en kies of maak een project.",
      "Koop API-tegoed bij ‘Billing’; tegoed van je aanmelding is niet genoeg.",
      "Open ‘API Keys’ en klik op ‘Generate API Key’.",
      "Kopieer de sleutel meteen: hij wordt maar één keer getoond.",
    ],
    paid: true,
    group: "ai",
  },
  {
    id: "anthropic",
    label: "Claude",
    purpose: "AI-testvragen aan de modellen van Anthropic",
    keychain: "api:anthropic",
    console: { name: "Claude Console", url: "https://platform.claude.com/keys/api-keys" },
    steps: [
      "Log in op de Claude Console of maak een account.",
      "Zet tegoed op je account bij ‘Billing’.",
      "Open ‘API keys’ en klik op ‘Create key’; vraagt de Console hoe je verbindt, kies ‘Continue with an API key’.",
      "Geef de sleutel een naam, kies bij ‘Linked account’ jezelf en bij ‘Scope’ een workspace, niet ‘Organization’.",
      "Kopieer de sleutel meteen: hij wordt maar één keer getoond.",
    ],
    paid: true,
    group: "ai",
  },
];

const byId = new Map(KEY_SERVICES.map((s) => [s.id, s]));

// The stored key, or undefined. Throws when the keychain cannot be read.
export const readKey = (id: KeyId) => invoke<string | null>("secret_get", { name: byId.get(id)!.keychain }).then((v) => v ?? undefined);
