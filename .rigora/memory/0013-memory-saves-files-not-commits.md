---
status: accepted
date: 2026-12-12
---

# 0013: The memory screen saves files; always items reach clients through the MCP server

**Context.** Project document 7.2 says saving a plan becomes a commit on the plan's branch, and that items can be set to load always.

**Decision.** Saving writes the file and nothing else: committing from the app would switch or touch branches the user may be working on, which AGENTS.md section 9 keeps behind an explicit click. Always items are sent as the MCP server's instructions when a client connects, so Claude Code, Codex and Cursor all get them without Rigora editing AGENTS.md.

**Rejected.** Committing on save (surprising writes to Git). Copying always items into AGENTS.md (two copies that drift).
