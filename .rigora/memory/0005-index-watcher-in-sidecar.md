---
date: 2026-12-12
status: accepted
load: on-request
---

# 0005: the index and its watcher live in the Node sidecar

**Decision.** The project index, including the file watcher, runs in the Node sidecar. The watcher is Node's `fs.watch` with `recursive: true`, filtered by `.gitignore` (package `ignore`) plus `node_modules` and `.git`. This differs from the project document (2.4), which puts the watcher in the Rust core with the `notify` crate.

**Why.** The index itself is Node (ts-morph), so one process owns both and no change events have to cross from Rust to Node. `rigora mcp` runs without a window and without Rust, and must work from the same code. Native watcher packages (`@parcel/watcher`, `fsevents`) cannot be bundled into the Node single executable (decision 0004); `fs.watch` is built in.

**Trade-off.** On Linux, Node's recursive watch adds a watch per folder, `node_modules` included; large projects can hit the inotify limit. shortcut: acceptable while Linux is not a main platform; move the watcher to Rust `notify` if that limit shows up.

**Rejected.** Rust `notify` with events over stdin (two places to keep in sync, nothing for `rigora mcp`). `chokidar` (extra dependency for what `fs.watch` already does on macOS and Windows).
