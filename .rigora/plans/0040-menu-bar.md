---
status: approved
step: done
branch: feat/menu-bar
---

# Plan 0040: native menu bar on macOS

Self-approved under the maintainer's autonomous run (screens from the design canvas). Board: MacMenubalk. The board: macOS draws the bar; we only supply the menus and shortcuts, through Tauri's menu API.

## Goal

On macOS, the menus from the board with the items that do something in the app today. Windows and Linux stay as they are.

## Steps

1. Rust (`src-tauri/src/menu.rs`), behind `#[cfg(target_os = "macos")]`: build the menu in `setup`. Tauri's predefined items for About, Diensten, Verberg, Toon alles, Stop, the Wijzig items (the webview needs them for copy and paste), Sluit venster, Volledig scherm and the Venster items. Our own items send one `menu` event with their id.
2. Command `menu_state(project, recent)`: the frontend calls it when the project or the recent list changes. It greys out the items that need a project and fills *Recente projecten*. A no-op on Windows and Linux.
3. `menu.ts`: id → action, tested, plus a test that every id in `menu.rs` is known. `App.tsx` listens for `menu` and runs the same code as the shortcut or button: the shortcut handler, `navigate`, `openProject`, the onboarding step *Project toevoegen* (as in the sidebar), `openFile` on the project folder (as on Overzicht), `openUrl` with the Over page's URLs, the theme setting of Instellingen › Weergave.
4. Nieuwe feature, Beveiligingsscan starten and Uitrollen naar staging: the page gets a `requested` callback and opens its own dialog or runs its own *Scan nu* once its data is loaded.
5. No double firing: on macOS the JS keydown handler is off, the menu accelerators own ⌘K, ⌘P, ⌘, and ⇧⌘C.
6. Docs: `docs/menu.md`, a line in `docs/screens/settings.md`. Decision 0063.

## Left out

- Zoeken naar updates: no updater.
- Nieuwe klant toevoegen and Projectinstellingen: no such flow or screen.
- Toon in Finder: there is no reveal command; `open_in_editor` only reveals the folder when VS Code is missing (decision 0054).
- Zoek ⌘F: no find in page.
- Toon of verberg zijbalk: the sidebar cannot collapse.
- Dichtheid: no density setting.
- Wat is er nieuw: no changelog page.
- Check marks on Thema: plain items; the setting itself is shown in Instellingen › Weergave.

## MCP

None: the menu only starts what the app already does.

## Not testable here

The real menu only shows in a running app on macOS: labels, accelerators, greyed-out items, Recente projecten and that ⌘C/⌘V still work in text fields need a check by hand with `pnpm tauri dev`.
