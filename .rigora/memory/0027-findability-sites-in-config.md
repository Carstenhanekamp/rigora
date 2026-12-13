---
status: accepted
date: 2026-12-14
---

# 0027: Vindbaarheid sites live in config.json, at most five

**Decision.** The sites Vindbaarheid checks are a list in `.rigora/config.json` under `findability.sites`, at most five origins, set only from the app. Without a list, the automatic choice of plan 0020 stays. Each site has its own cached report.

**Why.** The list is a project setting the team shares, like `domains`, so it belongs in the repo's config, not on one computer. Five keeps a full crawl of all sites (50 pages each) within a few minutes and the Issues page readable. Setting it only from a click keeps MCP read-only for anything that changes which hosts Rigora contacts.

**Alternatives.** Reuse `domains`: those are DNS names, often subdomains or mail-only domains that serve no site. A per-computer list: teammates would check different sites.
