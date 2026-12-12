---
status: approved
step: check
branch: feat/components
---

# Plan 0004: components overview

Self-approved under the autonomous MVP run; the maintainer reviews afterwards.

## Goal

All React components and screens of the app in one place, with where each one is used, so people and AI tools reuse what exists (project document 3.3). Near-duplicates, a typical vibe-coding problem, are flagged. The same list goes to AI tools through `rigora_list_components`.

## Steps

1. **Index** (`packages/index`): per component also
   - `propTypes`: one line per prop, `name: type` with `?` when optional, as written in the source.
   - `variants`: the literal values of a `variant` prop (`'primary' | 'secondary'`).
   - `shape`: the intrinsic JSX tags in source order (`button>span`), for duplicate detection.
   - `root` and `text`: the outermost intrinsic tag and the first literal text, for the card sketch.
   Cache schema goes up by one.
2. **Components model** (`components()`): per component the screens (page routes) that use it, through any chain of imports (file level), and `similar`: other components with the same prop names ("zelfde props"), the same JSX shape ("zelfde opbouw"), or the same root tag and name ending ("andere vorm"). Screens are the default exports of page files.
3. **Sidecar**: `components.get`.
4. **MCP**: `rigora_list_components` (below).
5. **Screen** `Componenten`, as on the board: top bar with counts and an Alles / Componenten / Schermen switch; a grid of cards (sketch, name, file, "N schermen"), duplicates with a dashed orange border and a "dubbel" label; a details panel with file, variants, props, used in, "Lijkt op", Open in editor and Toon in graaf (opens Structuur on a page that uses it). Nav item with the number of duplicates. Loading, empty and error states.
6. **Tests** for the model on the fixture (add near-duplicate buttons), the MCP answer and parse details.
7. **Docs**: `docs/screens/components.md`.

## MCP tool

`rigora_list_components({ path?, name?, duplicates?, cursor? })`

- Without `name`: `7 components · 3 screens · 2 near-duplicates`, then one line per component: `Name  file  used in N`, 50 per page, `More: cursor N`. `duplicates: true` lists only flagged ones.
- With `name`: file, props with types, variants, used in, looks like.

## Board

Componenten (and VerkComponenten1–3 for the variants).

## Done when

Matches the board, has loading, empty and error states, the MCP tool, tests, a docs page; checked in the browser preview on the fixture and on a real Next.js + Payload project.

## Out of scope

- Live previews in a sandbox (decision 0009): cards show a sketch from the JSX.
- "Naar Claude" (comes with the MCP profiles in slice 6).
- Props across files (types imported from another file show only names).

## Progress

- [x] 1. Index: prop types, variants, JSX shape, root tag and text
- [x] 2. Components model: usage through imports, look-alikes, duplicates
- [x] 3. Sidecar `components.get`
- [x] 4. MCP `rigora_list_components`
- [x] 5. Screen with nav count and Toon in graaf
- [x] 6. Tests
- [x] 7. Docs
- [ ] Manual check in the real window on macOS and Windows (maintainer)

Found on a real project: shadcn-style wrappers (`className`, `...props`) made every component look alike, so generic props and rest props are ignored and the props rule needs the same outer tag. Mockup apps with their own `package.json` inside the repo filled the list; the index now skips them unless the project is a monorepo.
