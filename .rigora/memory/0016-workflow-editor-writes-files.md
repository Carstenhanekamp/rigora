---
status: accepted
date: 2026-12-13
---

# 0016: Werkwijze bewerken writes files; turning a step off uses `disable-model-invocation`

**Context.** Project document 4.3 says saving a workflow is a commit. The maintainer chose files only (2026-12-13), as decided for the memory screen in 0013.

**Decision.** Opslaan writes the changed SKILL.md files, the order in `.rigora/config.json` and the AGENTS.md block, and nothing in Git; the changes go in with the next commit through a branch and a PR (main is protected). A step that is off keeps its folder and gets `disable-model-invocation: true`, so Claude Code no longer loads it by itself, and it is left out of the AGENTS.md block.

**Rejected.** Committing on save (it would have to pick or create a branch). Moving disabled skills to another folder (a rename in Git for a toggle).
