---
status: approved
step: done
branch: feat/settings-keys
---

# Plan 0027: Own API keys in Instellingen, then Bing and AI test questions

The user asked to connect PageSpeed Insights, Bing Webmaster Tools and AI models (ChatGPT, Gemini, Perplexity, Claude) with their own API keys, with a clear step-by-step plan per key on a settings screen, and to show where a key must be set. Self-approved under the autonomous run. Three PRs share this plan.

## Goal

One place, Instellingen › Koppelingen, where the user sets each key with numbered steps, and screens that use a key say *Stel een sleutel in bij Instellingen* until it is there.

## Steps

1. **Foundation and PageSpeed** (feat/settings-keys) ✓
   - Catalog `apps/desktop/src/keys.ts`: per service the label, purpose, keychain name, console link, steps in Dutch and whether it costs money; `readKey(id)`. Names in `API_KEYS` of `@rigora/adapters` (decision 0029).
   - Screen Instellingen (page `settings`) from a gear on the sidebar's account card, without an open project too: cards *Vindbaarheid* and *AI-testvragen*, a row per service with status, *Instellen*/*Wijzigen* and *Verwijderen*; the dialog with the steps, *Open <console>*, a password field and *Testen en opslaan*.
   - Sidecar `keys.test` {service, key}: one cheap request (`testKey` in `@rigora/adapters`); the UI stores the key with `secret_set` only after it.
   - PageSpeed with the own key: `liveWeb(resolve, key)` adds `&key=`; the UI passes it to `findability.check` on a click, MCP `rigora_findability` reads it on `fresh`. Vindbaarheid: Core Web Vitals tile and the *Bronnen* row point to Instellingen without a key.
   - Tests, docs page `docs/screens/settings.md`, a line in `docs/screens/findability.md`.
2. **Bing search data** (agent B): clicks, impressions and queries from Bing Webmaster Tools with `api:bing` on the Overzicht tab of Vindbaarheid (the Zoekprestaties card).
3. **AI test questions** (agent C): questions about the site to ChatGPT, Gemini, Perplexity and Claude with their keys on the AI-zichtbaarheid tab; each question costs a little on the user's own account.

## Out of scope

Google Search Console (needs OAuth, decision 0021b); keys per project; setting keys from MCP.

## Done when

Typecheck, tests and guard pass; each step list checked against the service's own documentation; docs updated.
