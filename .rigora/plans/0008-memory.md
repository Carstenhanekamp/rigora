---
status: approved
step: done
branch: feat/memory
---

# Plan 0008: Geheugen and Plannen

Self-approved under the autonomous MVP run; the maintainer reviews afterwards.

## Goal

Project document 7.2, boards Geheugen and GeheugenBewerken: the project's memory (AGENTS.md, decisions, plans) readable and editable in the app, a budget for what every AI session loads, and an inbox for what Claude Code remembers on this computer only.

## Data (`packages/core/src/memory.ts`)

- **AGENTS.md** in the project root: always loaded.
- **Decisions**: `.rigora/memory/*.md`. Title from the first `#` heading, date and status from the frontmatter.
- **Plans**: `.rigora/plans/*.md`. Status, step and branch from the frontmatter; PR and CI from the Git overview by branch.
- **Load**: `load: always` in an item's frontmatter, else on request. Switching writes only that line.
- **Budget**: bytes of AGENTS.md plus every always item; advised under 8 KB (Codex cuts AGENTS.md at 32 KiB).
- **Inbox**: Claude Code's auto memory for this project (`~/.claude/projects/<project path with - for every other character>/memory/*.md`, except `MEMORY.md`). *Naar AGENTS.md* adds the note as a bullet under `## Notities` in AGENTS.md; *Negeren* hides it. Handled notes are kept per computer in Rigora's cache folder.
- **Save**: writes the file through a temporary file. Rigora does not commit; the change shows on Git en omgevingen like any other.

## MCP

- `rigora_read_memory({ id? })`: without an id, one line per item (kind, id, title, load); with an id, that item's Markdown.
- `rigora_log_decision({ title, context, decision, consequences? })`: writes `.rigora/memory/NNNN-<slug>.md` with the next number; answers with the path.
- The MCP server's instructions carry the always items, so every client gets them at start.
- Profiles: read in all, log in Ontwerpen and Bouwen.

## Screen `Geheugen`

Tabs Geheugen and Plannen in the top bar. Left: Altijd geladen (with the budget bar), Besluiten, Inbox; or Lopend and Afgerond. Right: the document with its path, Altijd / Op aanvraag, Lezen / Naast elkaar / Bewerken, and Herstellen / Opslaan when changed. A plan shows its step, branch, PR and CI. Loading, empty and error states.

## Out of scope

- Commit on save to the plan's branch, conflict check between a note and AGENTS.md, Codex's local memories (kept in SQLite), creating a plan from the app.

## Progress

- [x] Memory model and reader (AGENTS.md, decisions, plans, Claude Code inbox), load switch, notes to AGENTS.md, decision log, tests
- [x] Sidecar `memory.get`, `memory.read`, `memory.save`, `memory.load`, `memory.inbox`
- [x] MCP `rigora_read_memory`, `rigora_log_decision`, always items in the server instructions
- [x] Screen with Geheugen and Plannen, reader, split view, editor, loading, empty and error states; Overzicht counts decisions from it
- [x] Docs, browser preview with this repo's own memory
- [x] Review (subagent): saves only over the text the edit started from, drafts kept per project in App and safe while saving, Altijd hidden while editing, symlinks written through, CRLF kept, handled notes come back when Claude Code changes them, root read once per call, decisions never share a number, one unreadable file left out, read errors shown
