---
status: approved
step: done
branch: feat/states
---

# Plan 0043: states (board Toestanden)

Self-approved under the maintainer's autonomous run. Board: Toestanden, the states of every screen and card.

## Goal

Close the gaps between the screens and the board's rules, with small shared pieces, without restructuring screens.

## Audit

- Laden: `PanelSkeleton` had no line after 10 s.
- Fout: inline error lines were red text (about 20 on the network screens); the rule is colour only on the icon.
- Verouderd: a failed refresh showed only an error (Vindbaarheid: the message in the top bar; Domeinen: a red line; Git: *Ophalen* failed silently; Bezoekers: the data was replaced by an error state).
- Bezig: already fine. Vindbaarheid, Domeinen and Git keep their data while refreshing and show progress on the top bar's button.
- Geen selectie: Beveiliging showed no detail card until a finding was clicked. The other detail panels select the first item.
- Leeg and Niet verbonden: already one sentence and one action.
- Bureau-editie: not in this repository (AGENTS.md 1–2).

## Steps

- `@rigora/ui`: `PanelSkeleton` gets `slow` (one timer, cleaned up on unmount; the line appears without animation, the pulse stops under Minder beweging). `ErrorLine`: the error icon in colour and neutral text.
- `apps/desktop/src/states.ts`: `isOffline(error)` and `staleText(error, at)`.
- Vindbaarheid, Domeinen, Bezoekers, Git: Verouderd in the top bar with *Opnieuw*; for a non-network error the message as an `ErrorLine`. Bezoekers keeps the last numbers per site and period in memory (decision 0065).
- `ErrorLine` instead of red text on Vindbaarheid (and its AI tab), Domeinen, Bezoekers, Hosting, Beveiliging, Git, Content and Database.
- Beveiliging: *Kies een bevinding in de lijst* in the detail column.
- Screen wording for slow loading on Vindbaarheid (crawl, Bing), Bezoekers, Hosting and Git.

## MCP

Unchanged: the states are UI only.

## Done when

- [x] Tests: `onSlow` with fake timers, `isOffline` and `staleText`
- [x] `docs/states.md`
