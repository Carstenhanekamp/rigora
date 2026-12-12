---
status: approved
step: ship
branch: feat/overview
---

# Plan 0006: Overzicht and Issues

Self-approved under the autonomous MVP run; the maintainer reviews afterwards.

## Goal

One issue model (project document 2.5) and the two screens on top of it (3.5, boards Main and Issues): a start screen with the key numbers, and one place for everything that needs attention.

## Issue model (`packages/protocol`)

`Issue { key, source, severity: "error" | "warning", title, place, area, at? }`

- `source`: `index` or `git` for now; `memory`, `scanner`, `crawl` and the rest come with their slices.
- `place`: `{ file?, line?, branch?, url? }`, shown as one mono line.
- `area`: the screen the issue belongs to (`components`, `git`, ...), so the row links there.
- `key`: source + rule + place, so the same finding is not listed twice after a new scan and an ignore survives.

Ignored issues are stored in the user's repo in `.rigora/ignored.json` (`[{ key, at }]`), so the team sees the same list. A key that no longer occurs is kept: it costs nothing and comes back if the finding does.

## First rules

| Rule | Severity | From |
|---|---|---|
| CI failed on a branch | error | Git overview |
| Component is a probable copy of a more used one | warning | Component index |

## Steps

1. `packages/core/src/issues.ts`: `buildIssues(components, git)`, `readIgnored(root)`, `setIgnored(root, key, ignored)`. Tests.
2. Sidecar `issues.get` (issues with an `ignored` flag), `issues.ignore({ key, ignored })`.
3. MCP `rigora_list_issues({ path?, severity?, ignored? })`: `2 errors · 5 warnings · 1 ignored`, then `error  title  place  → screen`.
4. Issues screen: Open / Genegeerd switch with counts, groups Fouten and Waarschuwingen, per row the icon, title, place, a link to the screen and Negeren / Terugzetten. Empty states for both tabs. Nav count: open issues, red when there is an error.
5. Overzicht screen, the new start page: a strip with routes, components, branches and decisions (`.rigora/memory/*.md`); commits per day over 14 days, you against Claude Code; *Aandacht nodig* with the three most important open issues and *Alle issues*; *Omgevingen* from the Git overview. The no-project, loading and error states move here from the Issues placeholder.
6. Docs: `docs/screens/issues.md`, `docs/screens/overview.md`.

## Out of scope

- *Naar Claude*, *Fouten naar Claude*, *Bij Claude* and *Taken bij Claude*: needs the task flow to Claude Code (later).
- A reason when ignoring (the board has none either); the MCP-tools ring on Overzicht (slice 6).
- Other sources: scanner, crawl, Search Console, domains.

## Progress

- [x] Issue model, ignored issues in the repo, tests
- [x] Sidecar `issues.get`, `issues.ignore`, `memory.count`; MCP `rigora_list_issues`
- [x] Issues and Overzicht screens with loading, empty and error states; Overzicht is the start page
- [x] Docs
- [x] Browser preview on a real project and the fixture
- [x] Review (subagent): overlapping ignores, a broken ignored.json kept intact, calendar days across clock changes, errors when ignoring, labels per row, chart values for screen readers, issues refresh with Ophalen
