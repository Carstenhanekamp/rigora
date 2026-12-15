# 0042 Shortcuts and one search palette

Date: 2026-12-15

## Choice
⌘K, ⌘P, ⌘, and ⌘⇧C (Ctrl on Windows and Linux) are handled once in App.tsx from a list in `shortcuts.ts`; the Sneltoetsen section shows the same list, so they cannot drift apart.

⌘K and ⌘P open the same palette: ⌘K over screens, recent projects, routes, components and open issues; ⌘P over projects only (the board's *Zoek een project ⌘P*). The palette searches only what the app already loaded: no extra call to the sidecar while typing. Routes are the pages that the project's components are used on.

⌘⇧C presses the *Naar Claude* button in the current screen's top bar when there is one, so each screen keeps its own send logic.

## Left out
⌘N *Nieuwe feature* and ⌘\ *Zijbalk tonen of verbergen*: there is no new-feature flow and no sidebar collapse yet. Each becomes one entry in `SHORTCUTS` when it exists.
