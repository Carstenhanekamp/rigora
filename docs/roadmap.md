# Roadmap: first slices

Each slice delivers data and adapter, MCP tool, screen and tests, and starts as a plan in `.rigora/plans/`. Numbers refer to the sections of the project document.

## MVP: foundation (macOS, own use, built locally)

| # | Slice | Plan section | Canvas board |
|---|---|---|---|
| 0 | Skeleton: Tauri shell, sidecar with JSON-RPC, open a project, sidebar, empty Issues page, `rigora mcp` answers | 11.3 | Main, Login, Onboarding 1–4 |
| 1 | Project index: watcher, ts-morph, Next.js routes, Payload collections, SQLite cache | 2.4 | none (data only) |
| 2 | App structure | 3.1 | Structuur |
| 3 | Components overview | 3.3 | Componenten |
| 4 | Git overview | 4.1 | Git |
| 5 | Overview and Issues, one issue model | 2.5, 3.5 | Main, Issues |
| 6 | MCP server with the first 10–15 tools and profiles | 7.1, 7.4 | Koppelingen |
| 7 | Memory: decisions and plans | 7.2 | Geheugen, GeheugenBewerken |

## v1: ship safely

Main/staging wizard (4.2), workflows with edit screen (4.3), database view (3.2), security dashboard (6.1), hosting (4.5), domain check (4.6).

## v2: growth

Findability (5.1, 5.2), visitor stats (5.3), quick installer (4.4), blog editor (5.4).

## Later

CMS management (5.5). Then the paid agency edition, which lives in `rigora-cloud`.

## Release track (parallel)

1. Own use: `pnpm tauri build` on the Mac, no certificate.
2. Open source without certificate: build instructions, server Docker image, unsigned builds on GitHub Releases.
3. Rollout to companies: Apple Developer Program and notarisation; Windows signing.
