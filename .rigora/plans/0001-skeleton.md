---
status: ready
step: design
branch: feat/skeleton
---

# Plan 0001: skeleton

## Goal

A Tauri 2 app that opens on macOS, opens a local project folder, shows the sidebar from the canvas and an empty Issues page. `rigora mcp` starts the sidecar without a window and answers one tool. Built locally, no certificate.

## Steps

1. **Workspace**: pnpm workspaces, TypeScript base config, Vitest. Add `packageManager` to the root `package.json` with the pnpm version in use.
2. **packages/ui**: Tailwind CSS v4 with the tokens from `docs/design/tokens.css`, React Aria Components, Inter. First components: Sidebar (floating card, traffic lights area as drag region, project switcher, account card with gear), TopBar (48 px, breadcrumb), Button (28 px pill), Badge.
3. **apps/desktop**: `create-tauri-app` with React + TypeScript + Vite. Window: `titleBarStyle: "Overlay"`, `hiddenTitle: true`. Sidebar top and page header get `data-tauri-drag-region`.
4. **Sidecar**: Node 22 program in `packages/sidecar` (or `apps/desktop/sidecar`), bundled as a Tauri sidecar, JSON-RPC over stdio. First method: `project.open(path)` returns name, framework guess and file count.
5. **Open project**: folder picker (Tauri dialog plugin), recent projects in the app data folder, not in the repo.
6. **Issues page**: empty state as on the Toestanden board.
7. **packages/mcp**: official TypeScript MCP SDK, stdio. One tool: `rigora_project_info` with a 3-line answer. `rigora mcp` starts it.
8. **packages/protocol**: empty package with MIT license and a `version` constant.
9. **CI**: add `ci.yml` with typecheck, unit tests and a Tauri build on macOS, Windows and Linux (no signing).
10. **Docs**: fill in the Commands section of CLAUDE.md and "Build from source" in the README.

## Done when

- `pnpm tauri dev` opens the app on macOS; a project opens and its name shows in the sidebar.
- The same works on the Windows PC (see `docs/windows.md`).
- `claude mcp add rigora -- pnpm --dir <repo> rigora mcp` works and `rigora_project_info` answers.
- `pnpm guard`, typecheck and tests are green in CI on all three operating systems.

## Out of scope

Login, server, updater, signing, any real index work.
