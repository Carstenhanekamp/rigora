---
status: approved
step: check
branch: feat/structure
---

# Plan 0003: app structure

## Goal

A map of the app (project document 3.1): pages, routes, API endpoints and what calls what. Pick a route on the left, see which components it renders and which API routes and Payload collections they reach; pick a node for its details and open the file. Built on the project index from plan 0002. Next.js app router only; the open question in 3.1 (Next.js first or generic) is answered with Next.js first, as the roadmap says.

## Steps

1. **Fixture**: give `fixtures/example-shop` links to follow: the root layout imports a `Nav` component through the `@/` alias, `ProductCard` fetches `/api/orders`, the orders route calls `payload.find({ collection: "orders" })`, one page starts with `"use client"`, and a `tsconfig.json` with `paths`.
2. **Index reads links** (`packages/index`): per file also
   - `deps`: imports resolved to project files: relative paths and `tsconfig.json` `paths` (`@/*` and the like), trying `.tsx`, `.ts`, `.jsx`, `.js` and `index.*`. Packages are skipped.
   - `fetches`: string literals starting with `/api/` passed to `fetch`, matched to a route path (dynamic segments match any value).
   - `collectionRefs`: `collection: "slug"` in object literals (Payload local API).
   - `client`: the file starts with `"use client"`.
   The cache schema goes to 2, so old caches are rebuilt once.
3. **Structure model**: `ProjectIndex.structure()` builds, per page route, its layout chain and the components imported directly by the page and its layouts; per component the API routes it fetches and the pages that use it; per API route the collections it touches. Direct imports only, one level (see decision 0008).
4. **Sidecar**: method `structure.get` returns the model; the app asks again after each `index.changed` with state ready.
5. **MCP**: new tool `rigora_get_structure` (see below).
6. **Screen** `Structuur`, as on the board:
   - Nav item "Structuur" under Issues; top bar with the crumbs and counts ("5 routes · 6 componenten · 1 API-route · 2 Payload-collections") and a Graaf/Lijst switch.
   - Left: the route tree, pages and API routes apart, as on the board.
   - Middle (Graaf): three columns, Pagina → Componenten → Data en API, with SVG lines; a node shows its name and one line ("page.tsx · server", "gebruikt in 3 pagina's", "GET · POST", "collection · 4 velden"). Selecting a node draws its lines dark, the rest light grey.
   - Middle (Lijst): a table of all routes (path, kind, file, methods).
   - Right: details of the selected node: file path, props (names), used in, gets data from, and an "Open in editor" button.
   - States: loading (skeleton while the index is busy), empty ("Geen routes gevonden" when there is no `app/` folder), error (the index error).
7. **Open in editor**: `tauri-plugin-opener` (MIT/Apache-2.0) opens the file with its default app. The path is checked to lie inside the open project before it is opened.
8. **Tests and docs**: Vitest for import resolution, fetch and collection links and the structure of the fixture; a sidecar test for `structure.get`; `docs/screens/structure.md`.

## Packages

Changed: `@rigora/protocol` (types), `@rigora/index`, `@rigora/mcp`, `apps/desktop` (sidecar, screen, opener plugin in Rust and JS), `@rigora/ui` (structure parts if they are reused), `fixtures/example-shop`. New dependencies: `tauri-plugin-opener` and `@tauri-apps/plugin-opener`.

## Data model

In `@rigora/protocol`:

- `IndexedFile` gains `fetches: string[]`, `collectionRefs: string[]`, `client: boolean`. Imports are resolved when the structure is built, not stored per file, so a new file is found without re-parsing its importers.
- `Structure { routes: StructureRoute[]; components: StructureComponent[]; collections: Collection[] }`
- `StructureRoute = Route & { client: boolean; layouts: string[]; components: string[]; apis: string[]; collections: string[] }` (components by `file#name`; for a page, `apis` and `collections` include what its components reach; for an API route, `collections` is what it touches)
- `StructureComponent = Component & { client: boolean; usedIn: string[]; apis: string[]; collections: string[] }` (route paths, slugs)

## MCP tool

`rigora_get_structure`, argument `route?: string`.

Without a route, a summary and the routes (first 50, then `cursor`):

```
5 routes · 6 components · 1 API route · 2 collections
/                     page  app/page.tsx
/products/[slug]      page  app/(shop)/products/[slug]/page.tsx
/api/orders           api   GET POST
…
```

With a route, what it uses:

```
/products/[slug] · page · server
Components: ProductCard (components/ProductCard.tsx), Nav (components/Nav.tsx)
API: /api/orders (GET POST) → orders
```

## Canvas board

`Structuur`.

## Done when

- The fixture gives exactly the expected links: page → components → API route → collection (tests).
- The Structuur screen matches its board, with loading, empty and error states, in both views.
- Selecting a route or node updates the graph and the details; "Open in editor" opens the file.
- The screen updates by itself after a saved change.
- `rigora_get_structure` answers in a few lines, with and without a route.
- A docs page; CI green on macOS, Windows and Linux.

## Out of scope

"Alleen gewijzigd" (needs Git, slice 4); "Naar Claude" (MCP slice 6); "lijkt op Button" and other near-duplicates (slice 3); prop types (names only); zoom and pan, and free layout of the graph; imports deeper than one level; fetches built from variables or template strings with expressions; server actions; the pages router; parallel and intercepting routes.

## Progress

- [x] 1–3: fixture, index links (fetches, collection references, use client), structure model; cache schema 2
- [x] 4–5: `structure.get` in the sidecar, `rigora_get_structure`
- [x] 6–7: Structuur screen (graph, list, details, loading, empty and error states), "Open in editor" with `tauri-plugin-opener`. The API view reads left to right: callers → API route → collections
- [x] 8: tests (19 in total) and `docs/screens/structure.md`
- [ ] Check in the real window (macOS) and on the Windows PC
