---
status: accepted
date: 2026-12-14
---

# 0031: AI test questions use the user's own keys, run only on a click, and keep only the last result

**Decision.** The test questions of Vindbaarheid › AI-zichtbaarheid live in `.rigora/config.json` under `findability.questions`, per site origin (at most 10, at most 200 characters). Rigora asks them to OpenAI, Gemini, Perplexity and Anthropic over each provider's own HTTP API with web search on, with the keys the user set in Instellingen (OS keychain, `api:<provider>`, shared plan 0027). The app reads the keys on the click on *Nu testen* and passes them in the RPC params; the sidecar uses them for that run and never stores or logs them, and errors are short fixed texts without the key or the provider's message. One small, cheap model per provider is a constant in `packages/adapters/src/aitest.ts`. The last run per site is kept in Rigora's cache folder; `rigora_findability` shows it as one line and never starts a test.

**Why.** Questions are an editorial choice the team shares, like the sites (0027) and keywords (0028). Every answer costs the user money on their own account, so a test never starts by itself, from a daily refresh or from an AI agent through MCP. Plain `fetch` keeps four provider SDKs out of the dependency tree. Perplexity's Sonar Chat Completions ended on 2026-09-27, so Sonar is used through the Agent API as `perplexity/sonar`.

**Alternatives.** A hosted service that runs the questions on a schedule: belongs in `rigora-cloud`, not here. Provider SDKs: four new dependencies for one request each. Following Gemini's grounding redirect links to find the real source URL: an extra request per source to Google; the source's title already holds its domain. Keeping a history of runs: answers vary from run to run, and a trend needs a schedule first.
