# 0054 Open in editor opens the project folder

Date: 2026-12-15

## Choice
*Open in editor* on Overzicht calls the existing `open_in_editor` command with an empty file, which now means the project folder. The folder must exist and is opened in VS Code. Without VS Code it is shown in the file manager: there is no text-editor fallback for a folder, and `open` on a folder is never used, because macOS starts a folder that is an app bundle.

## Options
- A second Tauri command: the same path handling twice.
- Open `AGENTS.md` or `package.json`: not what the button says.
