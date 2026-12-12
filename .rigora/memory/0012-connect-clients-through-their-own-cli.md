---
status: accepted
date: 2026-12-12
---

# 0012: Connect AI tools through their own CLI, with the profile in the project

**Context.** Connecting Claude Code, Codex or Cursor means writing a launch command for `rigora mcp` into the client's config. A project-level `.mcp.json` would hold an absolute path to the Rigora binary, which differs per computer and would end up in Git.

**Decision.** Use the client's own CLI where there is one: `claude mcp add --scope local` (per user, per project, not in Git) and `codex mcp add`. Cursor has no CLI, so Rigora merges one entry into `~/.cursor/mcp.json`. Which tools are on (the profile and switches) is a project setting in `.rigora/config.json`, shared through Git; the launch command is not.

**Rejected.** Writing `.mcp.json` and `.cursor/mcp.json` in the project: machine paths in the repo. Editing `~/.claude.json` directly: it is Claude Code's state file and changes often.
