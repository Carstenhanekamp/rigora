---
status: approved
step: ship
branch: feat/visitors
---

# Plan 0021: Bezoekers (visitor stats)

Pre-approved by the maintainer (roadmap v2, project document 5.3, board Bezoekers).

## Goal

Show the visitor numbers of the project's site next to the code, from the user's own Rybbit (open source, self-hostable analytics). No Rigora-hosted service, no Rigora-owned keys; telemetry stays off.

## Decision

The user connects their own Rybbit: address, site ID and their own API key. Address and site ID are not secret and go in `.rigora/config.json` (`visitors`). The API key goes in the OS keychain through the `keyring` crate (first secret in the app, so this slice adds the three Rust commands). The app hands the key to the sidecar per request; the sidecar never stores it. `rigora mcp` runs without the app and reads the key with the OS's own tool (macOS `security`, Linux `secret-tool`); on Windows it answers without numbers. See `.rigora/memory/0022-visitors-key-in-keychain.md`.

## Data (Rybbit API, `Authorization: Bearer`)

- `GET /api/sites/{site}/overview`: visitors (users), pageviews, sessions, bounce rate, visit duration.
- `GET /api/sites/{site}/overview/time-series?bucket=day`: visitors and pageviews per day.
- `GET /api/sites/{site}/metric?parameter=pathname` and `parameter=referrer`: top 10 pages and sources.
- Period: last 7, 30 or 90 days in the computer's time zone.
- Tracking script in the code: package.json and the layout, `_app` and `_document` files from the index are searched for Rybbit (`/api/script.js` with `data-site-id`, `@rybbit/js`), Plausible, Umami, Google Analytics, Vercel Analytics, PostHog, Fathom and Matomo. A Rybbit script fills in the address and site ID of the connect form.

## MCP

`rigora_visitors({ days? })`: one summary line, the top pages and sources; when not connected, which analytics script the code has. All profiles (Ontwerpen, Bouwen, Uitrollen).

## Screen

Board Bezoekers, view *Kerncijfers*: key figures, visitors per day, top pages, sources, and the Koppeling card (tracking script, Rybbit address, open in Rybbit, disconnect). States: loading, empty (not connected, with what the code has and the connect form), error (Rybbit refuses or cannot be reached).

## Out of scope

- *Ingebed* (the Rybbit dashboard inside the app with a saved session): needs a second webview and Rybbit's login cookie; *Open in Rybbit* opens it in the browser instead.
- The SEO column of *Verkeer naast SEO*: waits for Vindbaarheid (5.1).
- *Leesbaar via MCP* switch: the tool is switched on the MCP screen like every tool.
- Other analytics providers (Plausible, Umami): only detected, not read.

## Done when

- [x] Adapter with recorded (made-up) responses in `fixtures/rybbit/`, detection, tests
- [x] Keychain commands in Rust
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states
- [x] Docs page `docs/screens/visitors.md`
