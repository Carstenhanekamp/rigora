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
    purpose: "Measure Core Web Vitals on your own quota",
    keychain: "api:pagespeed",
    console: { name: "Google Cloud", url: "https://console.cloud.google.com/apis/library/pagespeedonline.googleapis.com" },
    steps: [
      "Sign in to the Google Cloud console with your Google account.",
      "Open the project picker at the top and create a new project, for example ‘Rigora’.",
      "In ‘APIs & Services’ › ‘Library’, find the ‘PageSpeed Insights API’ and click ‘Enable’.",
      "Go to ‘APIs & Services’ › ‘Credentials’ and click ‘Create credentials’ › ‘API key’.",
      "Under ‘API restrictions’, choose only the ‘PageSpeed Insights API’ and create the key.",
      "Copy the key and paste it below.",
    ],
    paid: false,
    group: "findability",
  },
  {
    id: "bing",
    label: "Bing Webmaster Tools",
    purpose: "Clicks, impressions and search terms from Bing",
    keychain: "api:bing",
    console: { name: "Bing Webmaster Tools", url: "https://www.bing.com/webmasters" },
    steps: [
      "Sign in to Bing Webmaster Tools with a Microsoft, Google or Facebook account.",
      "Add your site and verify it, or import it from Google Search Console.",
      "Click the gear (‘Settings’) at the top right and open ‘API access’.",
      "The first time, accept the terms and click ‘API Key’.",
      "Click ‘Generate API Key’, copy the key and paste it below.",
    ],
    paid: false,
    group: "findability",
  },
  {
    id: "openai",
    label: "ChatGPT",
    purpose: "AI test questions to the OpenAI models",
    keychain: "api:openai",
    console: { name: "OpenAI Platform", url: "https://platform.openai.com/api-keys" },
    steps: [
      "Sign in to the OpenAI Platform; the API is paid separately from ChatGPT Plus.",
      "Add credit to your account under ‘Settings’ › ‘Billing’.",
      "Open ‘API keys’ and click ‘Create new secret key’; the first time, OpenAI asks for your phone number.",
      "Give the key a name, for example ‘Rigora’, and create it.",
      "Copy the key right away: it is shown only once.",
    ],
    paid: true,
    group: "ai",
  },
  {
    id: "gemini",
    label: "Gemini",
    purpose: "AI test questions to the Google models",
    keychain: "api:gemini",
    console: { name: "Google AI Studio", url: "https://aistudio.google.com/apikey" },
    steps: [
      "Sign in to Google AI Studio with your Google account.",
      "On the ‘API Keys’ page, click ‘Create API key’.",
      "Choose a Google Cloud project or let AI Studio create one.",
      "Copy the key and paste it below. Without billing details, the free tier applies.",
    ],
    paid: false,
    group: "ai",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    purpose: "AI test questions to Perplexity, with web search",
    keychain: "api:perplexity",
    console: { name: "Perplexity API", url: "https://console.perplexity.ai" },
    steps: [
      "Sign in to the Perplexity API console and choose or create a project.",
      "Buy API credit under ‘Billing’; the credit from signing up is not enough.",
      "Open ‘API Keys’ and click ‘Generate API Key’.",
      "Copy the key right away: it is shown only once.",
    ],
    paid: true,
    group: "ai",
  },
  {
    id: "anthropic",
    label: "Claude",
    purpose: "AI test questions to the Anthropic models",
    keychain: "api:anthropic",
    console: { name: "Claude Console", url: "https://platform.claude.com/keys/api-keys" },
    steps: [
      "Sign in to the Claude Console or create an account.",
      "Add credit to your account under ‘Billing’.",
      "Open ‘API keys’ and click ‘Create key’; if the Console asks how you connect, choose ‘Continue with an API key’.",
      "Give the key a name, choose yourself under ‘Linked account’ and a workspace under ‘Scope’, not ‘Organization’.",
      "Copy the key right away: it is shown only once.",
    ],
    paid: true,
    group: "ai",
  },
];

const byId = new Map(KEY_SERVICES.map((s) => [s.id, s]));

// The stored key, or undefined. Throws when the keychain cannot be read.
export const readKey = (id: KeyId) => invoke<string | null>("secret_get", { name: byId.get(id)!.keychain }).then((v) => v ?? undefined);
