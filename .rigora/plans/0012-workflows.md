---
status: approved
step: ship
branch: feat/workflows
---

# Plan 0012: Werkwijzen

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards. The edit screen (*Werkwijze bewerken*) is plan 0013.

## Goal

Project document 4.3 and 2.7, board Werkwijzen: per running feature the step it is in (Ontwerpen, Bouwen, Checken, Testen, Uitrollen) and the checklist of that step, plus the skills that hold the workflow and whether AGENTS.md says the same for Codex.

## Data

- **Features**: plans in `.rigora/plans/` with `status`, `step` and `branch` in the frontmatter (already read by the memory slice). A feature runs while its plan's branch has commits that are not on the default branch or has an open PR, or while the plan has no branch yet and is still in design or build. Merged and deleted branches are done.
- **Steps**: before the plan's step are done, the plan's step is current. A short note per step: *goedgekeurd* or *wacht op goedkeuring*, the number of commits, the open checks, the PR.
- **Checklist of the current step**:
  - Ontwerpen: plan approved.
  - Bouwen: own branch, commits.
  - Checken: the project's own `lint` and `typecheck` scripts (from package.json), CI of the branch, Beveiliging (open errors), Claude /security-review (reported for this project), review of the diff by you.
  - Testen: the `test` and `e2e` scripts, CI.
  - Uitrollen: PR open, checks green, merge (a click on Git).
- **Local checks**: *Draai checks opnieuw* runs those scripts with the project's package manager, only when the feature's branch is checked out. The result (pass or fail, the first `file:line` in the output, the last lines) is kept in the cache folder per branch and commit, so a new commit makes it *niet gedraaid* again.
- **Skills**: `.claude/skills/*/SKILL.md` with the description from the frontmatter, in step order.
- **AGENTS.md**: a block between `<!-- rigora:workflow:start -->` and `<!-- rigora:workflow:end -->` lists the skills with their descriptions. *Gesynchroniseerd* when it matches the skills, otherwise *Verouderd* or *Ontbreekt*; *Bijwerken* writes the block (a file change, no commit, like the memory screen).

## MCP

- `rigora_workflow({ feature? })`: one line per running feature (title, branch, step, failing checks); with a feature, its steps and checklist. Profiles Ontwerpen, Bouwen, Uitrollen.

## Screen

Board Werkwijzen: running features on the left; the selected feature's title and branch, the step bar and the checklist with *Fouten naar Claude* (copies a prompt with the failing checks) and *Draai checks opnieuw*; the skills card with the AGENTS.md status. States: loading, empty (no running feature), error, running checks.

## Out of scope

- *Werkwijze bewerken*, writing SKILL.md and `.github/workflows/rigora.yml`, branch protection: plan 0013.
- *Nieuwe feature*: a feature starts when the AI writes a plan with the design skill.
- Ticking plan checklists through MCP (the AI edits the plan file).
- CI per check name (only the branch's overall CI state).

## Done when

- [x] Features, steps, checks and AGENTS.md sync with tests
- [x] Local check runner with tests
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/workflows.md`
- [x] Review (subagent): one run at a time per project, results on a dirty working tree marked, MCP overview capped at 10 features, a stray end marker before the block ignored, mono only on branch and paths, running marks follow the running feature, no explanatory line under the checklist
