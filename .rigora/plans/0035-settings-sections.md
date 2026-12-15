---
status: approved
step: done
branch: feat/settings-sections
---

# Plan 0035: Instellingen sections, shortcuts and search

Self-approved under the maintainer's autonomous run (screens from the design canvas). Board: Instellingen.

## Goal

Instellingen gets the sections of the board that fit a local, open source desktop app, and the app gets the shortcuts the board lists, with a search palette behind ⌘K.

## Steps

1. Settings per computer (`apps/desktop/src/appSettings.ts`): one localStorage entry `rigora.settings`, the same pattern as the recent projects. Theme, reduced motion, projects folder, open the last project at start, default MCP profile. Bad or missing values fall back to defaults.
2. Weergave: Thema (Licht, Donker, Systeem; Systeem follows the OS live) sets `data-theme` on `<html>`, which tokens.css already styles. Minder beweging follows `prefers-reduced-motion` until the user flips it; when on, `data-motion="reduce"` turns off animations and transitions. Dark tokens get the missing live colours and `color-scheme`; shared components with colours that disappear in dark (switch, popover ring) use tokens.
3. Algemeen: Projectenmap (where *Project openen* starts) and *Laatste project openen bij starten*.
4. AI-tools: Standaardprofiel for projects that have none yet (written to `.rigora/config.json` on a Verbinden click, only when unset and different from Bouwen), and a link to the MCP page for connecting tools.
5. Sneltoetsen: the list, and the keys app-wide: ⌘K search, ⌘P project switcher, ⌘, settings, ⌘⇧C *Naar Claude* in the current screen's top bar. Ctrl on Windows and Linux.
6. Search palette: screens, the open project's routes, components and open issues, and recent projects; ⌘P opens it with projects only. The sidebar gets the *Zoeken* field from the board.
7. Tests for the logic (shortcut matching and labels, palette filtering, settings parsing, theme and motion resolution). Docs: `docs/screens/settings.md`. Decisions in `.rigora/memory/` from 0041.

## Left out

- Account, Server en team: belong in `rigora-cloud`.
- Meldingen: built in parallel elsewhere; the section list takes it as one more entry.
- Updates, open at login, keep running in the background: there is no updater, autostart or tray plugin yet. Adding one is a separate plan (new Rust and JS dependencies, capabilities).
- Taal: Dutch only for now.
- Dichtheid and Cijfers laten oplopen: no list density switch or count-up animation in the app yet.
- Maximaal aantal tools: the MCP code only advises a maximum (`ADVISED_MAX`), it does not enforce one.
- ⌘N Nieuwe feature and ⌘\ sidebar: no new-feature flow and no sidebar collapse yet.

## MCP

No new tool: these are settings of the app on this computer, not of the project. The default profile ends up in the project's config, which `rigora_project_info` and the MCP server already read.
