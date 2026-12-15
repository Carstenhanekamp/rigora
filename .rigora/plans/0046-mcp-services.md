---
status: approved
step: done
branch: feat/mcp-services
---

# Plan 0046: Diensten on the MCP screen

Approved by the lead as part of building the designed boards (board MCP en AI-tools: *Diensten*).

## Goal

Diensten lists the services the MCP tools use, each with its real state: GitHub *Gekoppeld* or *Fout*; each host the project uses *In gebruik* or *Fout* with a short reason; *Geen host* with *Koppelen* when there is none.

## Data

- `McpOverview.services` replaces `McpOverview.github`: `{ id, name, state: "ok" | "off" | "error", reason? }` for GitHub and each host in use (`none` for no host or an unreadable config).
- `serviceStates(github, hosts)` in `packages/mcp/src/clients.ts`: GitHub from `gh auth status` as before (missing or signed out is *Fout*); hosts from `readHosts` (the project's environments in `.rigora/config.json`, and its files when no production environment is configured, as on Hosting). A homeserver without an address is *Fout*; an unreadable config is one *Fout* row for the hosts.
- No secrets are read: Rigora keeps no host token (decision 0070).

## Screen

- One row per service. *In gebruik* for a host (not *Gekoppeld*: no login behind it). *Koppelen* (*Geen host*) and *Oplossen* (a host in *Fout*) open Hosting. No *Ontkoppelen* (decision 0070). No Aikido (no adapter).
- The rows load with the rest of the page (one `mcp.get`), so the page's own loading and error states cover them; a failure of one service shows on its row.

## MCP

No new tool. `rigora_hosting` already uses these hosts.

## Tests

`serviceStates`: GitHub signed in, missing or signed out; only used hosts; no host; homeserver without address; unreadable config; with `readHosts` on a temporary project.

## Docs

`docs/screens/mcp.md`, Diensten.
