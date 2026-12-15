---
status: approved
step: done
branch: feat/findability-board
---

# Plan 0026: Vindbaarheid as on the boards, with a focus keyword

The user found the screen unlike the design and missed the focus keyword ("Het vindbaarheidscherm is niet hetzelfde als het design en ik kan ook geen focus keyword invullen"). Self-approved under the autonomous run.

## Goal

Vindbaarheid matches boards Vindbaarheid, VindPaginas, VindTechniek and VindAI where Rigora has the data, and a page can get a focus keyword.

## Steps

1. Top bar as on the boards: the four tabs (above the content on windows narrower than 1280 px), a site menu (globe, host, *Sites beheren…*) and *Opnieuw crawlen*.
2. Pagina's detail in three cards: snippet with path and status; SEO and GEO rings, *Focus-zoekterm*, rules per group with *Naar Claude* on failing ones; structured data and *Waar dit staat*. On wide windows list and detail scroll on their own, the table head stays.
3. Focus keyword: `findability.keywords[site][path]` in `.rigora/config.json` (decision 0028), sidecar `findability.keyword`, rules `kw-title` and `kw-description` from `withKeywords` in `@rigora/checks`, applied when a report is read. MCP shows the keyword in the page view.
4. *Naar Claude* on every problem in Eerst oplossen and Techniek.
5. Tile rows keep their height when a page scrolls (Vindbaarheid, Domeinen, Beveiliging).

## Out of scope

Search Console, Bing and AI test questions (no data without OAuth or model keys, decision 0021b); setting the keyword from MCP; *Bewerk in Content* (no Content screen yet).

## Done when

Typecheck, tests and guard pass; the four tabs checked in a browser against the real sidecar; docs page updated.
