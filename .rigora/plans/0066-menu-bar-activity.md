---
status: approved
step: build
branch: feat/menu-bar-activity
---

# Plan 0066: what Rigora is doing, in the macOS menu bar

Goal: see from any app what Rigora and Claude are working on, without opening the window. A menu bar item shows the
running task and its step; a click opens a small panel with the same list as Bezig and Claude tasks on Overview.

Board: canvas "Rigora menubalk-activiteit" (https://claude.ai/artifact/Ac7AiE3yyAryNKD1f2j5gC), boards
*Menu bar: open panel* and *Menu bar item: states*. The board *Option: plain macOS menu* was the alternative; not chosen
(decision 0097).

## Steps

1. **Data, no new source.** App.tsx already builds `running` (sidecar activity plus Claude tasks in run or check,
   plan 0051). It sends a short snapshot to Rust with `invoke("tray_state", …)` whenever it changes: project name, the
   lead task (title, step n of m, step titles), the other jobs (label, `done of total` when known) and what is up next.
   Nothing new in the sidecar or `@rigora/protocol`.
2. **Menu bar item** (`src-tauri/src/tray.rs`, macOS only, as decision 0063). Tauri `tray-icon` feature. Item = icon
   plus title (`set_title`), following the States board:
   idle: Rigora mark, no text · one task: `AI visibility: Welke… 1/5` · more: adds `+2` · only a Rigora job: label and
   percentage · needs you (task in check): orange dot and `Review ready` · just done: `Done` for 5 s, then idle.
   Title cut at about 28 characters. While anything runs the ring turns: 8 pre-drawn PNG frames swapped every 120 ms in
   Rust, stopped when idle and with Reduce Motion on (one still frame).
3. **Panel window.** A second window, label `tray`: no decorations, transparent, 360 px wide, height from its content,
   on all spaces, not in the Dock or window list. Created hidden at startup so it opens at once; shown under the item
   on click, hidden on blur or Escape. It loads the same frontend with `#tray`; `main.tsx` renders `TrayPanel.tsx`
   instead of the app. Rust forwards each snapshot to it as a `tray` event.
4. **TrayPanel.tsx**, built from the existing parts: the running-task block of `TasksCard` (orbit icon, shimmer title,
   steps), the Rigora jobs with a thin progress bar, Up next, footer `Done today: n tasks` and `All tasks`.
   Open Rigora shows and focuses the main window; All tasks also opens Issues (sends the existing `menu` event, so
   App.tsx runs it as it runs menu clicks). Nothing in the panel merges, deploys or stops a task (AGENTS.md section 9).
   Empty state: `Nothing running`. No project open: `No project open` and Open Rigora.
5. **Capabilities.** Add `tray` to the windows in `capabilities/default.json` (events and app commands are in
   `core:default`). No new plugins.
6. **Tests.** Unit test for the snapshot → title function (each state of the States board, the cut at 28 characters).
   By hand on macOS: open, blur to close, light and dark menu bar, two displays, Reduce Motion.
7. **Docs.** `docs/screens/overview.md`: a section *Menu bar*.

## As built

- Rigora's own jobs show how long they run (`2 min`), not `128 of 340`: the sidecar's activity has no counts yet.
  A progress bar for them waits until it does.
- The ring is drawn in Rust (no icon files); *Done* is a green dot, *needs you* an orange one.
- Closing the main window on macOS hides it, and the Dock icon brings it back, so the snapshot keeps coming.
- The panel window is transparent, which needs `macOSPrivateApi` (fine outside the Mac App Store).
- "Needs you" is a task in *draft* or *pr*, not *check* (Rigora is still busy then).

## Files

`apps/desktop/src-tauri/Cargo.toml` (feature `tray-icon`), `src-tauri/src/main.rs`, new `src-tauri/src/tray.rs`,
`src-tauri/icons/tray/` (frames, idle mark), `src-tauri/capabilities/default.json`, `apps/desktop/src/App.tsx`,
`src/main.tsx`, new `src/TrayPanel.tsx`, new `src/tray.ts` (+ test), `docs/screens/overview.md`.

## MCP

No new tool: `rigora_task` already answers what runs, one line per task. The panel shows the same data.

## Done when

- The item matches every row of the States board and the panel matches *Menu bar: open panel*.
- The panel opens without a visible delay and updates live while open.
- Windows and Linux build and run unchanged.
- `pnpm guard`, `pnpm typecheck` and `pnpm test` pass.

## Out of scope

- Windows and Linux tray (decision 0063 keeps menu bar work macOS only for now).
- Stopping or starting tasks from the panel.
- Showing activity while the main window's webview is gone: the snapshot comes from the main window, which stays alive
  when closed on macOS. If that changes, the sidecar must feed the tray directly.
- A setting to hide the item.
