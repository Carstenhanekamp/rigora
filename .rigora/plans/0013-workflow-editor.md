---
status: approved
step: done
branch: feat/workflow-editor
---

# Plan 0013: Werkwijze bewerken

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards. The maintainer chose (2026-12-13): saving writes the files and does not commit, like the memory screen (decision 0013, 0016).

## Goal

Project document 4.3, 2.7 and the board WerkwijzeBewerken: edit the workflow steps without writing Markdown. Per step the name, when it applies, the rules for Claude, the checks with their command, what happens when a check fails (repair itself with at most 1 to 3 tries, block, warn) and whether approval is needed. A live preview of SKILL.md on the right.

## Data

- **Step** = a skill folder `.claude/skills/<folder>/SKILL.md`. Parsed into: name (`# title`), when (`description` in the frontmatter), active, rules (the numbered list), checks, fail rule, tries, approval. Text the editor does not know (other paragraphs, other frontmatter keys) is kept as it is.
- **Format written**: frontmatter `name` (the folder), `description`, and `disable-model-invocation: true` when the step is off; `# Title`; the rules as a numbered list; then the sections `## Checks` (`- Label: \`command\``), `## Als een check faalt` and `## Goedkeuring`. The fail rule lives in the skill itself, so the AI follows it without the app (2.7).
- **Order** of the steps: `workflow.order` in `.rigora/config.json` (folder names); without it, the step order Ontwerpen to Uitrollen as now.
- **Checks to choose from**: the project's own scripts (lint, typecheck, test, e2e, with its package manager), Semgrep, Gitleaks, OSV-Scanner, Claude `/security-review`, review by you.
- **Saving** writes only the steps that changed, the order, and the AGENTS.md block (only active steps, in order). No commit: the files show up on Git as changes.
- **Template**: a project without skills gets *Begin met de standaard werkwijze*: the five steps of the board, with the project's scripts.

## MCP

No new tool: the steps are the skill files, which the AI reads and edits itself; `rigora_workflow` lists them (unchanged).

## Screen

Board WerkwijzeBewerken, opened with *Bewerken* on the skills card of Werkwijzen. Steps on the left (pick, up, down, add), the selected step in the middle, SKILL.md on the right. Top bar: Klaar, and Herstellen and Opslaan while there are changes. Unsaved changes survive switching pages, as on Geheugen. States: loading, empty (template), error, saving.

## Out of scope

- Writing `.github/workflows/rigora.yml` from the checks (2.7): its own plan, because CI setup differs per package manager.
- Templates per kind of project (only the standard one), deleting a step (turn it off; delete the folder by hand), renaming a step's folder.

## Done when

- [x] Parse and render SKILL.md, round trip without changes on this repo's skills, with tests
- [x] Save: changed steps, order, AGENTS.md block, with tests
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/workflows.md` (section Bewerken)
- [x] Review (subagent): multi-line frontmatter values kept whole, a head with more than title and numbered list kept as text (code blocks not split), only changed folders validated, selection follows a moved row, tries cleared when the fail rule is not repair, no explanatory line under Goedkeuring
