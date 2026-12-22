---
status: accepted
date: 2026-12-22
---

# Slash commands are MCP prompts, and they always show

**Decision.** Rigora's commands are prompts on its MCP server, one per screen and way to work (plan 0071). They take no arguments. All of them show in every profile; one whose tool is off says which tool to turn on.

**Why.** Prompts show in the `/` menu of Claude Code without a file in the user's project. Claude Code gives an argument only the first word of what the user types, but shows the agent the whole line, so the text says "what I typed after this command". Hiding a command when its tool is off made *Build* look as if Rigora had no domains, hosting or blog.

**Alternatives.** Skill files in the user's project: they need installing and go out of date (plan 0070). Turning on more tools per profile: more than 15 make an agent worse (decision 0068).
