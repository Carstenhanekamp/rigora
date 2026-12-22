---
status: approved
step: build
branch: claude/mcp-slash-commands
---

# Plan 0071: Rigora as slash commands

## Goal

*Connected* does not say how to use Rigora. The server has tools only, so typing `/` in an AI tool shows nothing of Rigora. MCP prompts show there as commands, without a file in the user's project.

## What

One table of commands, one per screen of Rigora, plus the ways to work:

- Work: `issues`, `fix`, `feature`, `check`, `tasks`
- Project: `structure`, `components`, `database`, `git`, `memory`
- Safe and online: `security`, `security-review`, `findability`, `domains`, `hosting`, `packages`, `visitors`
- Content: `blog`, `content`
- Way of working: `workflow`, `workflow-setup`

Each one looks first and says what it found. What the user types after the command is what the agent does with it. Changes to code follow the working order of the server's instructions.

Every command always shows. When a tool it needs is off in the active profile, the command says which one to turn on in Rigora, so a user on *Build* still finds `domains`.

`workflow-setup` gives the agent the template that fits the project, the same one as *Add the default steps* on Workflows (plan 0045), with the project's own scripts as checks. Files that are already there are never overwritten.

The *Claude Code* card on MCP and AI tools shows how to find the commands.

## Files

- `packages/mcp/src/commands.ts`: the table and the texts
- `packages/mcp/src/index.ts`: registers them
- `apps/desktop/src/Mcp.tsx`: the card
- `docs/screens/mcp.md`

## Done when

- The commands show in Claude Code, and each gives the agent its text
- A command whose tool is off says which tool to turn on
- No command merges, deploys, publishes or changes DNS
- `pnpm guard`, `pnpm typecheck` and `pnpm test` are green

## Out of scope

- New templates or new tools
- A list of the commands in the app
