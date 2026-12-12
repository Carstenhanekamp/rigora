---
date: 2026-12-12
status: accepted
load: on-request
---

# 0004: sidecar in apps/desktop/sidecar, shipped as a Node single executable

**Decision.** The sidecar lives in `apps/desktop/sidecar`. It is plain Node 22 code. In development it runs with `node`; for `pnpm tauri build` it is bundled with esbuild into one file and turned into a binary with Node's single executable applications (SEA), placed where Tauri's `externalBin` expects it (`rigora-<target-triple>`). Shared logic (reading a project) lives in `packages/core`, so the sidecar and `packages/mcp` call the same function.

**Why.** No extra toolchain: every machine already has Node 22, and SEA is built in. Keeping it under `apps/desktop` keeps the package layout of AGENTS.md section 4 unchanged; `apps/server` will reuse `packages/core`, not the sidecar.

**Rejected.** Bun `--compile` (one more runtime on the Mac, the Windows PC and CI). `pkg` (no longer maintained). Logic in Rust (the index needs ts-morph, which is Node).
