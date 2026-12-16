# States

Every screen and card shows one of these states (board Toestanden). The shared pieces are in `@rigora/ui` (`Panel.tsx`) and `apps/desktop/src/states.ts`.

| State | What the user sees | Piece |
|---|---|---|
| Laden | The fixed shape of the content, no spinner. After 10 s one neutral line says what is happening (the screen's own words, else *Dit duurt langer dan gewoonlijk…*). | `PanelSkeleton` with `slow` |
| Leeg | One sentence and one action. The only place for explanation. | `PanelState` |
| Fout | What went wrong and what you can do. Colour only on the icon; the text stays neutral. Data that was there stays. | `PanelState error`, `ErrorLine` |
| Niet verbonden | What the connection gives, and connecting in one step. | `PanelState` with the action |
| Bezig | Progress in the top bar (*Controleren…*, *Crawlen…*, *Ophalen…*); the old data stays until the new data is in. It is still there after a visit to another page. | the button's label, `useBusy` |
| Geen selectie | The detail panel stays and says *Kies … in de lijst*. No arrows, no illustration. | a card with one line |
| Verouderd | A refresh failed: the last data stays, the top bar says *Offline · stand van 14:05* (network) or *Niet bijgewerkt · stand van 14:05* (any other error, with the error as an `ErrorLine`), and the button becomes *Opnieuw*. | `staleText`, `isOffline` |

## What runs now

While something runs, the card with *Index actueel* in the sidebar has one line per action above it, with how long it runs: every scanner (also a scan Rigora started by itself), a crawl, an AI test, a domain check, checks, an install, *Ophalen*, staging, the sign-in of Claude Code, and the task at Claude. A click opens its page. Actions shorter than half a second do not show. A long action that already runs is not started a second time (decision 0076).

## Verouderd per screen

Only data that already exists is shown; there is no extra cache for it (decision 0065).

- **Vindbaarheid**: the last crawl (cached by the sidecar per site), with its time. The reason a crawl failed is always shown too: a live site that is down is the finding.
- **Domeinen**: the last check (cached by the sidecar), with its time.
- **Bezoekers**: the last numbers of the same Rybbit site and period in this session. After a restart there are none, and a failure shows the error state.
- **Git**: the local branches and commits after a failed *Ophalen*, with the time of the last fetch that reached the remote (`.git/FETCH_HEAD`). A fetch that takes over a minute stops with *Ophalen duurde te lang*.

*Offline* is told by the error, not by `navigator.onLine`, and only for this computer's own connection: no DNS (`ENOTFOUND`, `EAI_AGAIN`, git's *Could not resolve host*), no network (`ENETUNREACH`, git's *Failed to connect*), or Domeinen's own offline check. A refused or silent server, a timeout, an HTTP or TLS error (git's 403, an expired certificate) or a bare *fetch failed* may be the other side: those say *Niet bijgewerkt* and show the reason.

## Not in this repository

The board's *Bureau-editie* state (a lock over paid features) is not built here: no paywalls in AGPL code (AGENTS.md, sections 1 and 2).
