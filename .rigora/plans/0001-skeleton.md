---
status: done
step: done
branch: feat/skeleton
---

# Plan 0001: skeleton

## Goal

A Tauri 2 app that opens on macOS, opens a local project folder, shows the sidebar from the canvas and an empty Issues page. `rigora mcp` starts the sidecar without a window and answers one tool. Built locally, no certificate.

## Steps

1. **Workspace**: pnpm workspaces, TypeScript base config, Vitest. Add `packageManager` to the root `package.json` with the pnpm version in use.
2. **packages/ui**: Tailwind CSS v4 with the tokens from `docs/design/tokens.css`, React Aria Components, Inter. First components: Sidebar (floating card, traffic lights area as drag region, project switcher, account card with gear), TopBar (48 px, breadcrumb), Button (28 px pill), Badge.
3. **apps/desktop**: `create-tauri-app` with React + TypeScript + Vite. Window: `titleBarStyle: "Overlay"`, `hiddenTitle: true`. Sidebar top and page header get `data-tauri-drag-region`.
4. **Sidecar**: Node 22 program in `apps/desktop/sidecar` (decision 0004), bundled as a Tauri sidecar, JSON-RPC over stdio. First method: `project.open(path)` returns name, framework guess and file count. The logic lives in `packages/core` (`readProject(path)`), so step 7 reuses it.
5. **Open project**: folder picker (Tauri dialog plugin), recent projects in the app data folder, not in the repo.
6. **Issues page**: empty state as on the Toestanden board.
7. **packages/mcp**: official TypeScript MCP SDK, stdio. One tool: `rigora_project_info` with a 3-line answer. `rigora mcp` starts it.
8. **packages/protocol**: empty package with MIT license and a `version` constant.
9. **CI**: add `ci.yml` with typecheck, unit tests and a Tauri build on macOS, Windows and Linux (no signing).
10. **Docs**: fill in the Commands section of CLAUDE.md and "Build from source" in the README.

## Packages

New: `apps/desktop` (with `sidecar/`), `packages/core`, `packages/ui`, `packages/mcp`, `packages/protocol`. Root: `tsconfig.base.json`, `vitest` config, `.github/workflows/ci.yml`.

## Data model

`packages/core`: `Project { name, path, framework: "nextjs" | "unknown", payload: boolean, fileCount }`. `name` comes from `package.json`, else the folder name. Framework guess: `next` in dependencies; `payload` in dependencies. File count skips `node_modules`, `.git`, `.next` and other build folders.

## MCP tool

`rigora_project_info`, input `{ path?: string }` (default: current folder). Answer, three lines:

```
my-app · Next.js + Payload
1,234 files
/Users/me/Developer/my-app
```

## Canvas boards

From "App manager – MVP-schermen": `Main` (sidebar, top bar), `Projectwisselaar` (project switcher), `Toestanden` (empty state of the Issues page). The account card in the sidebar shows only the local Git user name; no sign-in.

## Done when

- `pnpm tauri dev` opens the app on macOS; a project opens and its name shows in the sidebar.
- The same works on the Windows PC (see `docs/windows.md`).
- `claude mcp add rigora -- pnpm --dir <repo> rigora mcp` works and `rigora_project_info` answers.
- `pnpm guard`, typecheck and tests are green in CI on all three operating systems.

## Out of scope

Login, server, updater, signing, any real index work.

## Left over

- Playwright setup and a first screen test (the repo has none yet).
- Sidebar gear and search: come with the settings and search screens.
- Inter is not bundled until OFL-1.1 is on the license list (AGENTS.md section 3); the same check is open for Unicode-3.0, Zlib, 0BSD and BlueOak-1.0.0, which come in through Tauri, React Aria and dev tools.
- Manual test on the Windows PC (list in PR #1).
