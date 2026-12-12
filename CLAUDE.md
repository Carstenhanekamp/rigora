@AGENTS.md

## Claude Code specifics

- The workflow steps are skills in `.claude/skills/` (design, build, check, test, ship). Follow the one that matches the current step of the plan.
- Before writing code for a new feature, check `.rigora/plans/` for an existing plan. If there is none, write one first and ask for approval.
- Before you commit, run `pnpm guard`. If it fails, fix the cause; never edit the guard to make it pass.
- If a request touches anything in section 1 of AGENTS.md (website, payments, accounts, cloud infra, secrets, customer data), stop and say it belongs in `rigora-cloud`.
- When you work on the Windows machine, read `docs/windows.md` first.

## Commands

- `pnpm install`: install everything (Node 22.18+, pnpm via corepack, Rust for the app)
- `pnpm tauri dev`: build the sidecar and start the desktop app
- `pnpm tauri build`: build the app locally (unsigned)
- `pnpm rigora mcp`: start the MCP server on stdio (`pnpm rigora` alone is the sidecar)
- `pnpm test`: unit tests (Vitest)
- `pnpm typecheck`: typecheck all packages
- `pnpm guard`: repo guard (run before every commit)
