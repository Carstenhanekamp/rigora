---
status: approved
step: done
branch: feat/mcp-services
---

# Plan 0046: Diensten on the MCP screen

Approved by the lead as part of building the designed boards (board MCP en AI-tools: *Diensten*).

## Goal

Diensten lists the services the MCP tools use, each with its real state: *Gekoppeld*, *Koppelen* (not connected) or *Fout* with a short reason.

## Data

- `McpOverview.services` replaces `McpOverview.github`: `{ id, name, state: "ok" | "off" | "error", reason? }` for GitHub, Vercel and Homeserver.
- `serviceStates(github, hosts)` in `packages/mcp/src/clients.ts`: GitHub from `gh auth status` as before (missing or signed out is *Fout*); Vercel and Homeserver from `readHosts` (the project's environments in `.rigora/config.json` and its files, as on Hosting). A homeserver without an address is *Fout*; an unreadable config is *Fout* on the host rows only.
- No secrets are read: Rigora keeps no host token (decision 0070).

## Screen

- One row per service. *Koppelen* on Vercel or Homeserver opens Hosting, where *Nieuw doel* connects it. No *Ontkoppelen* (decision 0070). No Aikido (no adapter).
- The rows load with the rest of the page (one `mcp.get`), so the page's own loading and error states cover them; a failure of one service shows on its row.

## MCP

No new tool. `rigora_hosting` already uses these hosts.

## Tests

`serviceStates`: connected, not connected, gh missing or signed out, homeserver without address, unreadable config; with `readHosts` on a temporary project.

## Docs

`docs/screens/mcp.md`, Diensten.
