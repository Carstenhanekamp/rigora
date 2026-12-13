---
status: accepted
date: 2026-12-13
---

# 0017: component cards get a live render

**Context.** Decision 0009 chose a sketch from the JSX for the MVP. The maintainer finds the sketch does not show the components well and chose a real render.

**Decision.** Rigora bundles each component with Vite (shims for Next.js-only modules, the project's CSS and tsconfig paths) and renders it in a sandboxed iframe without network access. The sketch stays as the fallback for server components and components that fail. Screens show the real page only when the user asks, through the project's own dev server. Plan 0018.

**Why.** Running the project's own dev server would need a route per component in the user's repo and is slow; Rigora's own bundle writes nothing in the repo and isolates failures per component.

**Rejected.** Screenshots of the running site per component (needs a route per component); keeping only the sketch.
