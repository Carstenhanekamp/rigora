---
status: accepted
date: 2026-12-12
---

# 0010: Open in editor goes through a Rust command, never the default app

**Context.** "Open in editor" used the opener plugin's `openPath`, which opens a file with the OS default app. On Windows the default for `.js` is Windows Script Host, so clicking it on `route.js` in a cloned repo runs that file. The capability also allowed `**`, so any script in the webview could open any file or program on disk.

**Decision.** A Rust command `open_in_editor(root, file)` canonicalises the path, refuses anything outside the project folder or not a file, and opens it in an editor: VS Code when installed (`open -b com.microsoft.VSCode` on macOS, `code.cmd -g` on Windows, `code -g` on Linux), else the default text editor (`open -t`, Notepad), else it shows the file in the file manager. The webview has no opener permission any more.

**Rejected.** Keeping `openPath` with an extension allow-list: the default app per extension differs per machine and still runs things.

**Later.** An editor setting (Cursor, Zed, WebStorm) in Instellingen.
