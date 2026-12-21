---
status: proposed
step: design
branch: claude/lucid-noether-n56seg
---

# Plan 0067: data paths and a map on Structure

Goal: the builder sees how data reaches a page in their own app, and learns the server/client split from it.
On Structure they pick a page and a collection (or an API route) and the path between them lights up, hop by hop,
each hop opening the file and line it comes from. From a collection they see every page that shows it. What Rigora
cannot follow is a labelled gap, not a missing line. A *Map* view shows the whole app the same way:
sections of the app, the API routes and collections they reach, and the lines between them. Pilot of decision
0098; the same paths and map are in `rigora_get_structure`.

Questions this must answer, using only the screen (the check by hand in *Done when*):
- Where does the data on this page come from?
- Which pages change if I change this collection?
- Where does this page cross from the browser to the server?

A fourth question, for the map (step 6):
- How does my whole app hang together: which parts share an API route or a collection?

Board: none yet. Draw *Structuur: data path* boards on the design canvas before building: a selected path in the
graph, hop details, a gap, the server/client crossing, *Where used* from a collection, and the loading, empty and
error states. Plus *Structuur: map* boards: the map, a selected collection with the sections that reach it, a
selected section, and a large app (more sections than fit). The open questions below are decided on the canvas.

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
3. **Protocol** (`packages/protocol`, MIT): `PathHop`, `DataPath`, `PathGap`, `MapSection`, and `where`/`gaps` on
   `IndexedFile`.
4. **Sidecar**: JSON-RPC `structure.paths` with `{ route, target }` or `{ collection }`, and `structure.map`,
   answered from the index like `structure.get`.
5. **Screen** (`apps/desktop/src/Structure.tsx`), as on the board:
   - Selecting a collection or API route node lights every path from the page to it. Today only a selected component
     rings forward (the `chain` in `Graph`).
   - Details of a lit path list its hops: label, side, `file:line`, *Open in editor*. The crossing between client and
     server is marked between two hops. A gap shows what was not traced and where.
   - Details of a collection get *Where used*: the pages that reach it, each clickable.
   - *Copy prompt* includes the lit path in the same words as the MCP answer.
   - Loading: the graph stays and the path appears when ready. Empty: "No path from <page> to <collection>" plus
     the gaps on the page, if any. Error: the usual error row of the screen.
6. **Map: the whole app** (`apps/desktop/src/Structure.tsx`, new `StructureMap`), a third option *Map* in the
   top bar's switch next to *Graph* and *List* (*List* stays: it is the table of every route, without links).
   Built after steps 1–5, because it reuses `upstream`. Same three fixed columns as the Graph (decision 0008),
   computed from the index:
   - **Sections**: pages grouped by their first URL segment (`/products`, `/blog`; the home page on its own),
     each with its page count. Route groups in brackets do not count as a segment.
   - **API routes**, and **Collections**.
   - Lines: a section to an API route when one of its pages fetches it, a section to a collection when its pages
     reach it on the server, an API route to its collections. A line from client code to the server is marked as the
     crossing, as on a path.
   - Components are left out: on a real app they would fill the map. The Components screen shows them.
   - Select a collection: the sections and API routes that reach it light up (`upstream`). Select a section: its
     pages in Details, each opening the Graph for that page. Select an API route: the sections that fetch it.
   - A column with more nodes than fit scrolls on its own. Loading, empty and error: as the Graph.
7. **Open at a line**: `open_in_editor` gets an optional line (`code -g file:line`; other editors open the file).
   The path checks of decision 0010 stay as they are.
8. **MCP** (`packages/mcp/src/index.ts`): no new tool. `rigora_get_structure` gets `to` (a collection slug or an
   API route, with `route`) and `collection` (alone: where it is used). Answer: one line per path, for example
   `/products/[slug] → ProductCard (client) ⇢ /api/products → products`, where `⇢` is the client-to-server
   crossing, then `file:line` per hop on request. Gaps as one line: `not traced: fetch with a built URL,
   components/Cart.tsx:42`. At most 5 paths, then "and n more". With `map: true` (and no route): one line per
   section, `/products (3 pages) → /api/products, products`, 50 at a time, then `cursor`.
9. **Tests**: `paths.ts` on `fixtures/example-shop`, plus cases for: a helper hop, an API hop with a dynamic segment,
   a client-to-server crossing, a gap ending a path, two routes to one collection, a cycle in imports, the cap of 5.
   Sections of the map: grouping by first segment, route groups in brackets, the home page, lines through API
   routes. `formatStructure` with `to`, `collection` and `map`. The index keeps its current results for files without gaps.
10. **Docs**: `docs/screens/structure.md`, sections *Data paths* and *Map*; the table *What Rigora reads* gets lines and
    gaps, and the gap kinds and data passed as props are listed under *Not read yet*.

## Files

`packages/protocol/src/index.ts`, `packages/index/src/parse.ts`, new `packages/index/src/paths.ts` (+ test),
`packages/index/src/index.ts` (cache version, export), the sidecar's structure handler,
`apps/desktop/src/Structure.tsx`, `apps/desktop/src-tauri/src/editor.rs`, `packages/mcp/src/index.ts` (+ test),
`docs/screens/structure.md`.

## MCP

`rigora_get_structure`, extended as in step 8. The tool count stays the same (the list is already over the advised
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
3. **A map of the whole app**: decided, it is in this plan (step 6), on Structure, not on Overview, which is for
   what needs attention. Open on the canvas: whether sections can be opened in place to show their pages, or only
   in Details (*Recommended:* only in Details, so the columns never reflow).

## Done when

- The screen matches the *Structuur: data path* boards, with loading, empty and error states.
- The screen matches the *Structuur: map* boards, with loading, empty and error states.
- The maintainer answers the four questions above on a real project using only the screen, and every answer
  matches the code.
- Every hop opens its file at the right line; every gap names its file and line.
- `rigora_get_structure` with `to`, `collection` and `map` answers in a few lines, in the same words as the screen.
- Windows and Linux: project paths stay `/`-separated as today, and opening at a line works with `code.cmd -g`.
- `pnpm guard`, `pnpm typecheck` and `pnpm test` pass.

## Out of scope

- Issue rules on paths (a client component reaching the database, import cycles, layer boundaries, complexity).
  They follow from this data in a later plan.
- Ignores that check whether the code changed, tasks with "must not change" and "done when" sections, comparing
  paths before and after a change in Check. Decision 0098, later plans.
- Agent-drawn architecture diagrams, share cards, animation, a layout engine (decision 0098).
- Runtime tracing: everything here is read from the source, nothing runs.
