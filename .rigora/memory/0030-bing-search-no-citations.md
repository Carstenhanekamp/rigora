---
status: accepted
date: 2026-12-14
---

# 0030: Bing Webmaster Tools with the user's own API key, without AI citations

**Decision.** The Zoekprestaties panel on Vindbaarheid reads Bing Webmaster Tools with the user's own API key (OS keychain, account `api:bing`, set on Instellingen; shared plan 0027). The app reads the key with `secret_get` and sends it to the sidecar with each `bing.get`; `rigora mcp` reads it with `readKeychain`. Rigora shows the last 28 days: clicks and impressions from `GetRankAndTrafficStats` (daily rows), the top 10 queries and pages from `GetQueryStats` and `GetPageStats` (weekly rows, summed; position weighted by impressions). The site is matched by host in `GetUserSites` and asked with the URL Bing stores. Good answers are cached an hour per site and key; the cache file name holds a hash, never the key. No AI citations are shown or claimed.

**Why.** Unlike Search Console (decision 0021b), Bing's API works with a per-user API key, so no Rigora-owned secret is needed. Bing's API has no method for the AI Performance (Copilot citation) report; that is only in the web UI, so Rigora says nothing about citations rather than guess.

**Limits.** Bing wants the key in the query string; it is never logged and never part of an error message (tested). Weekly rows dated before the 28 days are left out whole, so the query table can cover a little less than 28 days. On Windows `rigora mcp` cannot read the keychain (decision 0022), so the MCP answer has no Bing numbers there. Positions are shown as Bing sends them; not checked against a real account.

**Later.** Read Copilot citations when Microsoft ships the API.
