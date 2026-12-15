---
status: approved
step: done
branch: feat/board-pass-overview
---

# Plan 0037: Board pass on Overzicht, Geheugen and Werkwijzen

Self-approved under the autonomous run.

## Goal

Close the gaps between three screens and their boards (Main, Geheugen, Plannen, GeheugenBewerken, Werkwijzen).

## Steps

1. Core:
   - `newMemoryFile(root, kind, title, branch?)` writes the next numbered file in `.rigora/memory` (a decision with *Choice* and *Options*) or `.rigora/plans` (a plan with `status: draft`, `step: design`, and `branch` when given). It shares the numbering with `logDecision`. No commit (decision 0013). See decision 0051.
   - A decision that still has `[NOG INVULLEN]` becomes an issue *Besluit zonder reden: <title>* (source and area `memory`), also in `rigora_list_issues`. See decision 0053.
   - The index summary counts API routes, for the sub-line under Routes.
2. Sidecar: `memory.new` (`kind`, `title`), `workflow.feature` (`title`: refused with uncommitted changes; branch `feature/<slug>` from `origin/<default>` with `createBranch`, then the plan), and light calls for Overzicht: `mcp.tools` (profile and active tools), `mcp.claude` (whether Claude Code has Rigora, cached a minute), `hosting.hosts` (hosts from the config and files, no GitHub or probes). See decision 0052.
3. Overzicht:
   - Top bar: *Claude Code verbonden* chip when the Claude client is connected (`mcp.claude`), *Open in editor* opens the project folder (decision 0054: `open_in_editor` with an empty file opens the folder).
   - Stat sub-lines: `<n> pagina's · <n> API`, `<n> bijna-dubbel`, `<n> CI-run mislukt`, `laatste <ago>`.
   - Activiteit: the total of the last 14 days and `↑ n%` / `↓ n%` against the 14 days before (`readGit` also counts the commits of the period before its window).
   - Omgevingen: the host from the hosting config after the branch (`· Vercel`).
   - MCP-tools card under Omgevingen: a ring and `<n> van max. 15 actief · profiel <profiel>`.
   - *Aanvullen* on a *Besluit zonder reden* row opens Geheugen at that decision, in *Naast elkaar*.
   - Taken bij Claude: a ✦ tile for the running task, *Alles →*.
4. Geheugen: *Nieuw* opens a dialog (Besluit or Plan, Titel); after *Maken* the new file opens in *Bewerken*. After a save the note says `Opgeslagen · commit op <branch>`.
5. Werkwijzen: *Nieuwe feature* (primary) opens a dialog with the name; it makes the branch, switches to it and writes the plan; the feature is then selected.
6. Tests: numbering and both templates, the slug, the memory issue, the activity change. Docs: `docs/screens/overview.md`, `memory.md`, `workflows.md`.

## MCP

No new tool. `rigora_list_issues` lists the decisions without a reason too.

## Done when

Typecheck, tests and guard pass, and the docs pages describe the new actions.

## Out of scope

- The *botst* chip in the inbox: telling whether a note contradicts AGENTS.md needs more than a text match.
- The *Wie* filter on Activiteit, and *Vastgelegd door Claude Code* under the decision row (Git blame per file).
- Choosing the start branch or the branch name of a new feature.
