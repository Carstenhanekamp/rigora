---
status: approved
step: ship
branch: feat/mcp
---

# Plan 0007: MCP tools, profiles and connecting AI tools

Self-approved under the autonomous MVP run; the maintainer reviews afterwards.

## Goal

Project document 7.1 and 7.4, board Koppelingen: see which `rigora_` tools an AI tool gets, keep the set small per phase of work, and connect Claude Code, Codex and Cursor with one click.

## Tool registry (`packages/mcp`)

Every tool gets metadata next to its registration: name, module (screen), a short note on its answer (`summary · 50 per page`), and the profiles it is on by default.

| Profile | On by default |
|---|---|
| Ontwerpen (`design`) | project info, structure, components, issues (memory with slice 7) |
| Bouwen (`build`) | all |
| Uitrollen (`ship`) | project info, git, issues (memory with slice 7) |

The profile and per-profile switches live in the project's `.rigora/config.json` (`mcp: { profile, overrides: { build: { rigora_git: false } } }`). `rigora mcp` reads it at start and registers only the active tools; `RIGORA_PROFILE` overrides the profile. A client sees changes the next time it starts the server.

Usage: every tool call writes `{ client, tool, at }` to `mcp-calls.json` in Rigora's cache folder, so the screen shows when a client last called.

## Connecting clients

The command is the `rigora` binary itself (`process.execPath` of the sidecar, plus the script in development) with `mcp`.

| Client | How | Connected when |
|---|---|---|
| Claude Code | `claude mcp add --scope local rigora -- <cmd> mcp` in the project folder | `claude mcp get rigora` succeeds there |
| Codex | `codex mcp add rigora -- <cmd> mcp` | `codex mcp get rigora` succeeds |
| Cursor | merge `rigora` into `~/.cursor/mcp.json` | the entry is there |

The clients' own CLIs write their own config, so Rigora never edits their files by hand where a CLI exists. A client whose CLI is missing shows *Niet gevonden*. Connecting is always a click.

## Screen `MCP en AI-tools`

Client cards (status, last call, *Verbinden*), the tools table with the profile switch and a switch per tool, *Contextbudget* (active tools against the advised 15), *Diensten* (GitHub through `gh`; others with their slices). Loading, empty and error states.

## MCP

No new tool: this screen manages the tools, and a client already sees which tools it has.

## Out of scope

- Profiles chosen by the workflow (4.3), a token per client (only stdio is offered), Vercel and SSH services, the MCP Interviewer tests.

## Progress

- [x] Tool registry with profiles in `.rigora/config.json`, `RIGORA_PROFILE`, only active tools registered, calls noted
- [x] `rigora mcp [folder]`; connecting Claude Code and Codex through their CLI, Cursor through its file
- [x] Sidecar `mcp.get`, `mcp.set`, `mcp.connect`; screen with loading and error states; `Switch` in `packages/ui`
- [x] Tests, docs, browser preview
- [x] Review (subagent): a broken config.json left alone, quick switches queued and answered without asking the clients again, closed stdin and 10 s timeout for the CLIs, no launch from a temporary app copy, an entry for another Rigora counts as off and is replaced, a missing folder fails; Sidebar pressed state
