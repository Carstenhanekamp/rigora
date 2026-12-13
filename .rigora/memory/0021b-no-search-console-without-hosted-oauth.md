---
status: accepted
date: 2026-12-13
---

# 0021b: No Search Console or Bing data in the open source app for now

**Decision.** Clicks, queries, indexing status and AI citations from Google Search Console and Bing Webmaster Tools are left out. The screen shows them as *niet gekoppeld*. PageSpeed Insights is used without a key, for the home page only.

**Why.** Both APIs need OAuth with a client ID and secret. A secret shipped in an open source desktop app is public, and a hosted token exchange is a Rigora service, which belongs in `rigora-cloud`. PageSpeed Insights works without a key at a low rate, enough for one page per crawl.

**Later.** A user's own OAuth client (entered once, kept in the OS keychain) could make this work without a Rigora-owned secret; that is its own plan.
