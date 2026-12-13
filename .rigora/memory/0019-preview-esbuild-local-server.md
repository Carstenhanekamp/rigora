---
status: accepted
date: 2026-12-13
---

# 0019: component previews bundle with esbuild and load from a local server

**Context.** Plan 0018 named Vite as the bundler and a sandboxed iframe as the place to render. Two things got in the way. The sidecar ships as one Node single executable (decision 0004): Vite 8 loads native Rolldown bindings and many files at runtime, which a single executable cannot do. And an iframe with `srcdoc`, `blob:` or `data:` inherits the app's CSP (`script-src 'self'`), so its inline script would not run.

**Decision.**
- The sidecar bundles each component with esbuild (already used to build the sidecar). esbuild's binary ships next to the sidecar as a second Tauri `externalBin`, found through `ESBUILD_BINARY_PATH`. Tailwind v4 CSS goes through Tailwind's own compiler (pure JavaScript, bundled into the sidecar), with the class names in the component's source files as candidates. Next.js modules and server code are replaced by stand-ins (`apps/desktop/sidecar/preview/shims.ts`).
- The page is served by the sidecar from `127.0.0.1` on a random port, behind a random token, with its own CSP header (`default-src 'none'`, inline script and style only, `sandbox allow-scripts`). The iframe also has `sandbox="allow-scripts"`. The app's CSP gets `frame-src http://127.0.0.1:*`.
- One bundle per component, built when its card scrolls into view (two at a time, 30 s limit) and kept in memory by the mtimes of the project files it read. Failed builds are not kept.
- The bundle only reads files whose real path (symlinks followed) is inside the project or the Git checkout around it (monorepos); anything else fails the build, so no other file on the computer can reach the frame or the stored error text.
- The binary is called `rigora-esbuild`, so it never clashes with a system `esbuild` in Linux packages.
- A render that never reports back stays "pending"; the next run does not start it by itself (it may have frozen the app) and asks for a click.

**Frame-src.** `frame-src http://127.0.0.1:*` lets the app's own document frame any local port, not only the preview server. It stays because the port is random (fixed ports clash), the app's document only frames URLs it got from the sidecar, and a framed page is still sandboxed and cross-origin, so it cannot reach the app. The live page (decision 0020) adds `localhost:*` for the project's dev server on the same grounds.

**Why.** It works inside the packaged sidecar (checked with the built binary), needs no Rust change, and keeps the component's code out of every process except the sandboxed frame.

**Rejected.** Vite programmatically (does not run in the single executable). `srcdoc` iframes (blocked by the inherited CSP; loosening the app's `script-src` would weaken the app itself). A Tauri custom protocol (more Rust and per-platform URL differences for the same result). One bundle for all components (one failing import would break every card).
