---
status: accepted
date: 2026-12-14
---

# 0029: The user's own API keys live in the OS keychain, per computer

**Decision.** Keys for PageSpeed Insights, Bing Webmaster Tools, OpenAI, Gemini, Perplexity and Anthropic are set on the Instellingen screen and stored in the OS keychain under fixed names (`api:pagespeed`, `api:bing`, `api:openai`, `api:gemini`, `api:perplexity`, `api:anthropic`). One key per service per computer, not per project. A key is stored only after one cheap request with it succeeded. The MCP server reads the same names with `readKeychain`.

**Why.** These are personal accounts that bill the user, so they belong to the person, not to a repository shared through Git. The keychain is the rule for secrets (AGENTS.md section 6). Plain API keys need no OAuth client, so decision 0021b's objection (a public client secret or a hosted token exchange) does not apply; Search Console still needs OAuth and stays out.

**Alternatives.** Per project in `.rigora/config.json`: a secret in a shared file. Per project in the keychain: the same key entered again for every project. Store without testing: a typo shows up later as a vague failure on another screen.
