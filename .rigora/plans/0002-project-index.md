---
status: approved
step: build
branch: feat/project-index
---

# Plan 0002: project index

## Goal

Rigora knows what is in a project: files, imports and exports, React components with their props, Next.js routes and Payload collections. The index is built once, kept in a local SQLite cache, and updated per changed file while the app is open. It is the shared source for the Structure, Components and Database screens, the checks and the MCP server (project document 2.4).

Targets: a first index of a 500-file project within 10 s, an update after a change within 1 s.

## Steps

1. **Fixture**: extend `fixtures/example-shop` with known routes (a route group, a dynamic segment, a catch-all, an API route), components with props, and two Payload collections.
2. **packages/index, reading**: ts-morph parses each `.ts`/`.tsx`/`.js`/`.jsx` file on syntax only (no type checker): imports, exports, components (PascalCase functions or arrow functions that return JSX) and their prop names from an inline type or an interface/type in the same file.
3. **Next.js routes**: from the app router conventions in `app/` or `src/app/`: `page`, `layout`, `route` (with its exported HTTP methods), dynamic `[id]`, catch-all `[...slug]`, optional `[[...slug]]`, route groups `(group)` left out of the path.
4. **Payload collections**: objects typed or `satisfies` `CollectionConfig`: `slug` and top-level fields (name and type).
5. **Cache** (decision 0006): `node:sqlite` in the OS cache folder, one row per file with its parse result, keyed by mtime and size. Reopening a project parses only changed files. A schema version clears the cache when the reader changes.
6. **Watcher** (decision 0005): in the sidecar, `fs.watch` recursive on the project, filtered by `.gitignore` (package `ignore`) plus `node_modules` and `.git`. A change re-reads that file and sends a JSON-RPC notification `index.changed` to the app.
7. **Sidecar methods**: `project.open` also starts the index; `index.status` returns the current state, also sent as the notification `index.changed`.
8. **MCP**: `rigora_project_info` gets a fourth line with the index; in `rigora mcp` the index is brought up to date from the cache on each call (no watcher there).
9. **Screen**: the index status card at the bottom of the sidebar, as on the Main board: "Index bijwerken…", "Index actueel" with "214 bestanden · 12 s geleden" below it, or an error line.
10. **Tests and timing**: Vitest against the fixture (exact routes, components, collections), cache reuse, watcher update; a script that generates a 500-file project and prints the timings.

## Packages

New: `packages/index` (depends on `@rigora/protocol`; new dependencies `ts-morph` MIT, `ignore` MIT). Changed: `@rigora/protocol` (types), `@rigora/mcp`, `apps/desktop/sidecar`, `apps/desktop/src`, `@rigora/ui` (status card), `fixtures/example-shop`.

## Data model

In `@rigora/protocol`:

- `IndexedFile { path, imports: string[], exports: string[], components: Component[], collections: Collection[] }` (paths relative to the project, with `/`)
- `Component { name, file, exported, props: string[] }`
- `Route { path, kind: "page" | "layout" | "api", file, methods?: string[] }`
- `Collection { slug, file, fields: { name, type }[] }`
- `IndexSummary { files, routes, components, collections, indexedAt }`
- `IndexStatus`: indexing, ready with a summary, or error with a message

Cache table `files(path PRIMARY KEY, mtime_ms, size, data JSON)` plus `meta(key, value)` for the schema version.

## MCP tool

`rigora_project_info`, now four lines:

```
example-shop · Next.js + Payload
14 files
/Users/me/Developer/example-shop
Index: 5 routes · 6 components · 2 collections
```

## Canvas board

`Main`: the index status card above the account card in the sidebar. No other screen in this slice.

## Done when

- The fixture gives exactly the expected routes, components and collections (tests).
- A generated 500-file project indexes in under 10 s on the Mac; a saved change shows up in under 1 s (timing script, numbers in the PR).
- Reopening a project parses only changed files (test).
- The sidebar shows the index status: busy, up to date with file count and age, or an error.
- `rigora_project_info` shows the index line.
- CI green on macOS, Windows and Linux; the watcher checked by hand on the Windows PC.

## Out of scope

Prisma, Drizzle and database introspection; near-duplicate components (slice 3); the pages router, parallel and intercepting routes; Payload globals and nested fields; the Structure and Components screens; a Rust watcher.

## Progress

- [x] 1–8: fixture, reader, routes, collections, cache, watcher, sidecar, MCP (commits 2f20f4f, 129233a)
- [x] 9: index status line in the sidebar
- [x] 10: tests (fixture, cache reuse, ignore, watcher) and `scripts/index-timing.mjs`. On the Mac: 500 files first index 314 ms, reopen 20 ms, change 83 ms; 5000 files 2.0 s, 185 ms, 240 ms
- [ ] Check in the real window (macOS) and on the Windows PC
