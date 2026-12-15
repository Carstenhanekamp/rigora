# Geheugen

The project's memory: the rules every AI session reads, the decisions made and why, and the plans. Everything is Markdown in your repo, so the whole team and every AI tool share it.

## Geheugen

- **Altijd geladen**: `AGENTS.md`, with the budget: the size of everything every AI session loads (AGENTS.md and the items set to *Altijd*). Keep it under 8 KB; Codex cuts AGENTS.md off at 32 KiB.
- **Besluiten**: one file per decision in `.rigora/memory`, like an ADR. *Altijd* or *Op aanvraag* per decision (`load: always` in its frontmatter). A decision that still has `[NOG INVULLEN]` in it gets *reden ontbreekt*, and is listed on Issues and Overzicht as *Besluit zonder reden*.
- **Inbox**: what Claude Code remembers about this project on this computer only (its auto memory). *Naar AGENTS.md* adds the note under `## Notities` in AGENTS.md, so the team has it, and opens AGENTS.md; *Negeren* hides it here.

## Plannen

Plans in `.rigora/plans`, *Lopend* and *Afgerond* (`status: done`). A plan shows its step (Ontwerpen, Bouwen, Checken, Testen, Uitrollen from `step:`), its branch, and the pull request and CI of that branch.

## Nieuw

*Nieuw* asks for *Besluit* or *Plan* and a title, and writes the next numbered file (decision 0051):

- a decision in `.rigora/memory/NNNN-<title>.md` with the date, `## Choice` and `## Options`, both `[NOG INVULLEN]`;
- a plan in `.rigora/plans/NNNN-<title>.md` with `status: draft` and `step: design`, and `## Goal`, `## Steps` and `## Done when` to fill in.

The file opens in *Bewerken*. Like a save, it is not committed.

## Reading and editing

*Lezen*, *Naast elkaar* or *Bewerken*. *Opslaan* (or ⌘S) writes the file and shows *Opgeslagen · commit op <branch>*: the plan's branch, else the branch you are on. Rigora does not commit it, so the change shows on Git en omgevingen like any other (decision 0013).

## For AI tools

- `rigora_read_memory`: one line per item with its id; with an id, that item's Markdown.
- `rigora_log_decision`: records a new numbered decision in `.rigora/memory`.
- `rigora_list_issues` lists the decisions without a reason too.
- The items set to *Altijd* are sent along when a client starts the MCP server.
