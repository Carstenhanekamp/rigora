---
status: proposed
step: design
branch: claude/lucid-noether-n56seg
---

# Plan 0067: data paths on Structure

Goal: the builder sees how data reaches a page in their own app, and learns the server/client split from it.
On Structure they pick a page and a collection (or an API route) and the path between them lights up, hop by hop,
each hop opening the file and line it comes from. From a collection they see every page that shows it. What Rigora
cannot follow is a labelled gap, not a missing line. Pilot of decision 0098; the same path is in
`rigora_get_structure`.

Questions this must answer, using only the screen (the check by hand in *Done when*):
- Where does the data on this page come from?
- Which pages change if I change this collection?
- Where does this page cross from the browser to the server?

Board: none yet. Draw *Structuur: data path* boards on the design canvas before building: a selected path in the
graph, hop details, a gap, the server/client crossing, *Where used* from a collection, and the loading, empty and
error states. The open questions below are decided on the canvas.

## Steps

1. **Index: lines and gaps** (`packages/index/src/parse.ts`). Each indexed file also records:
   - `where`: the first line of each import, fetch and collection reference, keyed `import:<spec>`, `fetch:<url>`,
     `collection:<slug>`.
   - `gaps`: what the index sees but cannot follow, with its line: `fetch` with a URL built from variables or a
     template string with values, a call to a server action (an import from a `"use server"` file).
   Both fields are optional, so older cache rows still read. The SQLite cache version goes up by one (decision 0006),
   so every project is indexed again once.
2. **Paths** (new `packages/index/src/paths.ts`). From the index and `buildStructure`'s helpers (`resolveImport`,
   `dataOf`, `matchesRoute`) build a directed graph of hops, each with `from`, `to`, kind (`layout`, `import`,
   `via-helper`, `fetch`, `collection`), file, line and side (`server` or `client`):
   - `pathsBetween(route, target)`: every simple path from a page to a collection or API route, at most 5, shortest
     first, with a `more` count.
   - `upstream(collection)`: the pages and API routes that reach it, with one path each.
   - Gaps on the way are hops of kind `gap`, so a path can end in "not traced".
   - A hop from a client file to the server (fetching an API route, or importing a helper that reaches Payload) is
     marked `crosses: true`. No issue is made of it in this plan.
   Components stay one level deep (decision 0008) unless the canvas decides otherwise (question 2).
3. **Protocol** (`packages/protocol`, MIT): `PathHop`, `DataPath`, `PathGap`, and `where`/`gaps` on `IndexedFile`.
4. **Sidecar**: JSON-RPC `structure.paths` with `{ route, target }` or `{ collection }`, answered from the index
   like `structure.get`.
5. **Screen** (`apps/desktop/src/Structure.tsx`), as on the board:
   - Selecting a collection or API route node lights every path from the page to it. Today only a selected component
     rings forward (the `chain` in `Graph`).
   - Details of a lit path list its hops: label, side, `file:line`, *Open in editor*. The crossing between client and
     server is marked between two hops. A gap shows what was not traced and where.
   - Details of a collection get *Where used*: the pages that reach it, each clickable.
   - *Copy prompt* includes the lit path in the same words as the MCP answer.
   - Loading: the graph stays and the path appears when ready. Empty: "No path from <page> to <collection>" plus
     the gaps on the page, if any. Error: the usual error row of the screen.
6. **Open at a line**: `open_in_editor` gets an optional line (`code -g file:line`; other editors open the file).
   The path checks of decision 0010 stay as they are.
7. **MCP** (`packages/mcp/src/index.ts`): no new tool. `rigora_get_structure` gets `to` (a collection slug or an
   API route, with `route`) and `collection` (alone: where it is used). Answer: one line per path, for example
   `/products/[slug] → ProductCard (client) ⇢ /api/products → products`, where `⇢` is the client-to-server
   crossing, then `file:line` per hop on request. Gaps as one line: `not traced: fetch with a built URL,
   components/Cart.tsx:42`. At most 5 paths, then "and n more".
8. **Tests**: `paths.ts` on `fixtures/example-shop`, plus cases for: a helper hop, an API hop with a dynamic segment,
   a client-to-server crossing, a gap ending a path, two routes to one collection, a cycle in imports, the cap of 5.
   `formatStructure` with `to` and `collection`. The index keeps its current results for files without gaps.
9. **Docs**: `docs/screens/structure.md`, a section *Data paths*; the table *What Rigora reads* gets lines and
   gaps, and the gap kinds are listed under *Not read yet*.

## Files

`packages/protocol/src/index.ts`, `packages/index/src/parse.ts`, new `packages/index/src/paths.ts` (+ test),
`packages/index/src/index.ts` (cache version, export), the sidecar's structure handler,
`apps/desktop/src/Structure.tsx`, `apps/desktop/src-tauri/src/editor.rs`, `packages/mcp/src/index.ts` (+ test),
`docs/screens/structure.md`.

## MCP

`rigora_get_structure`, extended as in step 7. The tool count stays the same (the list is already over the advised
15 in `tools.ts`).

## Open questions (for the canvas)

1. **Where the path lives**: lit inside the existing three-column graph, or as a strip of hops above it. The graph
   keeps the screen as it is; a strip reads top to bottom and has room for gaps and the crossing.
   *Recommended:* lit inside the graph, with the hop list in the Details panel. The builder learns the map they
   already see instead of a second picture of the same thing, and Details already holds file, line and *Open in
   editor*, which is where gaps and the crossing need room. A strip would repeat the graph.
2. **Deeper components**: a page's data often comes from a component inside a component. Follow imports deeper for
   paths only, leaving the graph one level deep (decision 0008)? Until then the path ends at the first level with
   the gap "deeper components not followed".
   *Recommended:* yes, for paths only. Follow imports up to 4 levels, and only along branches that end in data (a
   fetch or a collection), so a shared UI library is never walked. The graph stays one level deep; the deeper steps
   show in the hop list as "via ProductList → ProductCard". Otherwise the first question fails exactly where client
   components fetch their own data. Data a page passes down as props is not followed in this plan; the docs list it
   under *Not read yet*.
3. **A map of the whole app** (all routes, shared components and collections at once) on Structure or Overview:
   computed from the index, not drawn by an agent. Not in this plan; worth a board if the pilot helps.
   *Recommended:* no board now. Decide after the pilot's check by hand. If it comes, it belongs on Structure (an
   *All routes* view), not on Overview, which is for what needs attention.

## Done when

- The screen matches the *Structuur: data path* boards, with loading, empty and error states.
- The maintainer answers the three questions above on a real project using only the screen, and every answer
  matches the code.
- Every hop opens its file at the right line; every gap names its file and line.
- `rigora_get_structure` with `to` and `collection` answers in a few lines, in the same words as the screen.
- Windows and Linux: project paths stay `/`-separated as today, and opening at a line works with `code.cmd -g`.
- `pnpm guard`, `pnpm typecheck` and `pnpm test` pass.

## Out of scope

- Issue rules on paths (a client component reaching the database, import cycles, layer boundaries, complexity).
  They follow from this data in a later plan.
- Ignores that check whether the code changed, tasks with "must not change" and "done when" sections, comparing
  paths before and after a change in Check. Decision 0098, later plans.
- Agent-drawn architecture diagrams, share cards, animation, a layout engine (decision 0098).
- Runtime tracing: everything here is read from the source, nothing runs.
