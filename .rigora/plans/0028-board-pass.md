---
status: approved
step: build
branch: fix/board-pass-project
---

# Plan 0028: Board pass

Self-approved under the autonomous run.

## Goal

Close small visible gaps between screens and their canvas boards.

## Steps (this branch: project screens)

1. *Naar Claude* buttons that copy a prompt, as on Beveiliging:
   - Issues: *Fouten naar Claude* in the top bar (the open errors, else all open issues; off when there are none).
   - Structuur: *Naar Claude* in the top bar and in the details, for the selected node.
   - Componenten: *Naar Claude* in the top bar, for the selected component, with its look-alikes.
   - Database: *Vraag Claude om wijziging* in the details, for the selected table.
   - Overzicht: *Naar Claude* in the top bar, with the open issues (off when there are none).
2. Overzicht: top-bar line `<branch> @ <sha> · laatste index HH:MM`; chart card *Activiteit*. The legend stays *Jij en anderen*: the series counts every commit that is not Claude's.
3. Issues: time ago in the meta line, the area as a small grey link, new empty-state text.
4. Structuur: a selected component also rings the API routes and collections it feeds.
5. Database: top-bar line `<n> collections · alleen lezen` (Payload) or `<n> tabellen · alleen lezen`; the branch note names up to three differing fields, then `+n`.

Done in parallel branches: `fix/board-pass-build` and `fix/board-pass-growth`.

## Out of scope

Taken bij Claude (task queue), *Alleen gewijzigd*, comparing environments in Database, the rich-text blog editor, embedded Rybbit, account and team settings (rigora-cloud).
