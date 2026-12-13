---
status: approved
step: check
---

# 0018: Live component preview

**Goal.** A component card shows the component as it really looks in the project, not the sketch of decision 0009. The maintainer chose this on 2026-12-13 ("Echte weergave").

## Approach

Rigora bundles each component itself, separately from the project's own dev server, and renders it in a sandboxed iframe in the card. No file in the user's repo is written.

1. **Bundle** (sidecar, Vite, which is already a dependency of the desktop app): an entry that imports the component file, resolves the project's `tsconfig` paths (`@/…`) and imports the CSS the file imports (plain CSS, CSS modules, and Tailwind v4 through `@tailwindcss/vite` when the project uses it). The output is cached in `.rigora/` cache by file hash and rebuilt when the index sees the file change.
2. **Shims** for what only runs inside Next.js: `next/link` → `<a>`, `next/image` → `<img>`, `next/navigation` → a fixed router, `next/font` → the font's fallback. Server-only imports (`payload`, `server-only`, `fs`, database clients) become a module that throws, so the component falls back.
3. **Props** come from a real usage: the first JSX use of the component in the project with only literal props (strings, numbers, booleans, children text). Without one, from the props type: strings get the prop name, booleans false, `children` a word. Async server components, and components that throw while rendering, keep the sketch with a reason in the detail panel.
4. **Render**: built once for all components and cached; only changed files are rebuilt. One iframe per visible card, with `sandbox="allow-scripts"` (no same-origin), a CSP that blocks network requests, and a root per component with an error boundary. Cards outside the viewport stay sketches until scrolled into view, and cards scrolled away are unmounted. No permission prompt: the sandbox already keeps the code away from files, network and the app (maintainer, 2026-12-13).
5. **Detail panel**: the same render at full width, with the props it used.
6. **Screens, on request only**: a screen card keeps its sketch. The detail panel has *Toon echte pagina*, which starts the project's own dev script (or uses a dev server that already runs) and shows the route live in an iframe; a dynamic route (`/blog/[slug]`) gets the first matching link found on the site. Rigora stops a server it started when the project closes or the app quits. No background screenshots.
7. **MCP**: `rigora_list_components` adds per component whether it renders and, if not, why (one short line).

## Files

- `packages/index`: usage props from the AST (the index already knows where each component is used).
- `apps/desktop/sidecar`: `preview.build` and the bundle cache; the shims as files under `apps/desktop/sidecar/preview/`.
- `apps/desktop/src/Components.tsx`: the iframe card, a fallback to `Sketch`.
- Decision: `.rigora/memory/0017-components-live-preview.md`, superseding the sketch part of 0009.

## Done when

- On the example project in `fixtures/` and on a Next.js + Tailwind project, most client components render; server and failing ones show the sketch with a reason.
- A component that fetches, reads `window.parent` or loops does not affect the app (sandbox, CSP, a render timeout).
- Loading, empty and error states; docs page `docs/screens/components.md` updated; tests for usage props and the shims.

## Out of scope

- Server components with data (needs the project's own server).
- Editing props in the UI (Storybook controls), variants per prop.
- Screens rendered without the project's dev server, background screenshots of screens.

## Progress

- [x] 1. Bundle (esbuild instead of Vite, decision 0019)
- [x] 2. Shims
- [x] 3. Props
- [x] 4. Render
- [x] 5. Detail panel
- [x] 6. Screens, on request only (PR #22)
- [x] 7. MCP
