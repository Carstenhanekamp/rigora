---
status: approved
step: done
branch: feat/findability-sites
---

# Plan 0025: Vindbaarheid for up to five sites

Self-approved under the autonomous run; the user asked for it ("zelf tot een max van 5 domeinen instellen").

## Goal

The user chooses which sites Vindbaarheid checks, at most five (a website, a docs site, a second language), instead of the one address Rigora picks (plan 0020).

## Data

- `.rigora/config.json` → `findability.sites: string[]`, shared through Git. Each entry is an http(s) URL kept as its origin; duplicates are dropped with or without `www.`; at most 5. The sidecar and `setSites` refuse anything else; a hand-edited file is cleaned on reading (invalid entries left out, the first 5 kept).
- No list saved: the automatic choice of plan 0020 (production URL, else the first domain that serves HTML) is the only site, and the edit dialog starts with it. Nothing changes until the user saves.
- One crawl and one cached report per site (cache file per project and site). The automatic crawl on open is for the site shown, without PageSpeed (plan 0020).
- Issues: the current report of every site. With more than one site the title starts with the host. The first site keeps the key it had alone (`findability:<rule>:<severity>`), so an ignored issue stays ignored; the other sites' keys hold the host (`findability:<host>:<rule>:<severity>`). Decision 0027.

## Screen

Top bar: the site switch (Segmented up to 3 sites, a select above 3) when there is more than one site, *Sites* (dialog to add and remove addresses, *Opslaan*), *Opnieuw crawlen*.

## MCP

`rigora_findability({ site?, page?, fresh? })`: `site` is one of the configured sites (host or URL), default the first. With more sites, one line per site first. The list itself is read-only for MCP.

## Done when

- [x] Validation (max 5, duplicates, www, bad URLs) in core of the sidecar and MCP, tested
- [x] Cache per site, issues across sites, MCP `site`, tested
- [x] Screen: switch and dialog, states
- [x] Docs `docs/screens/findability.md`

## Out of scope

Different crawl settings per site, more than 5 sites, setting sites from MCP.
