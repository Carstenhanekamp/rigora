---
status: accepted
date: 2026-12-12
---

# 0011: Ignored issues live in the project's repo

**Context.** An issue can be ignored. Where that is kept decides who sees it: only this computer, or everyone on the project.

**Decision.** `.rigora/ignored.json` in the user's project, a list of `{ key, at }`. The key is source + rule + place, so the same finding keeps its ignore after a new scan. Committing the file shares it with the team, as the project document asks.

**Rejected.** The local SQLite cache: it is per computer and is thrown away when the schema changes.
