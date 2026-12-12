---
date: 2026-12-12
status: accepted
load: on-request
---

# 0006: index cache in node:sqlite, in the OS cache folder

**Decision.** The index cache is a SQLite file per project, opened with Node's built-in `node:sqlite` (unflagged since Node 22.13; the repo needs 22.18). It lives in the OS cache folder, not in the user's repo: `~/Library/Caches/rigora` on macOS, `%LOCALAPPDATA%\rigora\cache` on Windows, `$XDG_CACHE_HOME/rigora` or `~/.cache/rigora` on Linux, with a file name derived from the project path. One row per source file holds its parse result, keyed by mtime and size; WAL mode lets the app and `rigora mcp` read it at the same time.

**Why.** No dependency and nothing native, so it works inside the single executable (decision 0004). The cache can be thrown away at any time, so it belongs in the cache folder, not in `.rigora/` (which holds config, memory and plans that people commit).

**Rejected.** `better-sqlite3` (native addon, cannot go into the single executable). A JSON file (simple, but later slices need a real database for issues and history, and one store is easier than two).
