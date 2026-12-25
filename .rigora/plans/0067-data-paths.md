---
status: done
step: ship
branch: claude/lucid-noether-n56seg
---

# Plan 0067: data paths and a map on Structure

Goal: the builder sees how data reaches a page in their own app, and learns the server/client split from it.
On Structure they pick a page and a collection (or an API route) and the path between them lights up, hop by hop,
each hop opening the file and line it comes from. From a collection they see every page that shows it. What Rigora
cannot follow is listed per page as *Not traced*, never drawn as a clean line. A *Map* view shows the whole app the
same way: sections of the app, the API routes and collections they reach, and the lines between them. Pilot of
decision 0098; the same paths and map are in `rigora_get_structure`.

Questions this must answer, using only the screen (the check by hand in *Done when*):
- Where does the data on this page come from?
- Which pages change if I change this collection?
- Where does this page cross from the browser to the server?
- How does my whole app hang together: which parts share an API route or a collection? (the map)

Board: none. The maintainer asked for the build overnight (2026-12-20), so there are no boards before it. The
screens follow this plan and the existing Structure screen's parts; screenshots of every state go to the
maintainer, and boards are drawn from them only if changes are wanted. The screens are not done until the
maintainer accepts those screenshots (AGENTS.md section 5).

Approved 2026-12-20: the maintainer let the build start once the plan review had no more findings (three
rounds, no remaining MUST).

Two parts, two commits: **A** (steps 1–5 and 7–10, data paths) and **B** (step 6, the map). One PR or two is the
maintainer's choice at ship.

## Model

A **hop** goes from one file or route to the next: `layout` (page → layout), `import` (to a component, also
through a barrel file), `helper` (to a file without components that holds data calls), `fetch` (to an API route),
`action` (a call to a server action), `collection` (to a Payload collection or global). Each hop has the file and
line it is written on.

**Sides**, as in the Next.js App Router: a hop is `client` once the path has passed a `"use client"` file, because
everything such a file imports also runs in the browser; it is `server` before that and again after a `fetch` or
`action` hop. `crosses: true` only on a `fetch` or `action` hop made from the client: that is the browser calling
the server. A client-side `helper` hop that reaches Payload is not a crossing; it gets `inBrowser: true` ("runs in
the browser"). No issue is made of it in this plan.

**Gaps** are per page, not hops: what the index sees on the page's files but cannot follow. Kinds: `fetch-url`
(a URL that is fully variable, not under `/api`, or matching several API routes equally), `deep-helper` (a helper of
a helper that still has data calls below it), `deep-component` (a component past the depth limit that still has data
below it). Each gap has file and line.

## Steps

### Part A: data paths

1. **Index: lines, methods, server actions, re-exports** (`packages/index/src/parse.ts`). Each indexed file also
   records:
   - `where: Record<string, number>`: the first line of each import (`import:<spec>`), fetch
     (`fetch:<METHOD> <url>`) and collection reference (`collection:<slug>`).
   - `requests: { url, method, line }[]`: fetch calls with their HTTP method (default `GET`). A template URL keeps
     its static parts and turns each `${…}` into the segment `*` (`/api/products/*`). `fetches` stays as it is for
     existing readers, and now also holds template URLs under `/api`.
   - `server: boolean` for a file that starts with `"use server"`, and `actions: string[]` for exported functions
     with an inline `"use server"`.
   - `gaps`: fetch calls whose URL cannot be read (`fetch-url`), with line.
   - Re-exports (`export { X } from "./X"`, `export * from "./X"`) count as imports, so barrel files
     (`components/index.ts`) no longer end a chain.
   - Each `byExport` entry also lists the imported names its function uses, so a route handler `GET` that calls an
     imported `getProduct` can be followed to its helper.
   The cache schema goes from 15 to 16 (`packages/index/src/index.ts`), which re-indexes every project once.
2. **Route matching** (`packages/index/src/structure.ts`): `matchesRoute` treats a `*` segment in a URL as any one
   segment. A URL that matches several API routes goes to the most specific (static segments before `[x]` before
   `[...x]`). A catch-all inside the `(payload)` route group is Payload's REST API: it only takes URLs no other
   route matches, and is shown as `Payload REST: <slug>`. When the most specific matches tie (`/api/*` against
   every one-segment route), Rigora picks none: the fetch becomes a `fetch-url` gap. API → collection uses the
   route's handler for the fetch's method (`byExport[METHOD]`) and follows the helpers that handler imports, as
   `dataOf` does, so a POST no longer claims what only GET reads; when the method's handler is not found, the
   route's whole data counts, as today. Helpers re-exported through a helper barrel (`export *`, `export { x } from`)
   are followed to the file that defines them.
3. **Paths** (new `packages/index/src/paths.ts`), from the indexed files and the helpers of step 2:
   - A hop graph per page: page → layouts → components (direct, then deeper: up to 4 levels, and only along
     components whose subtree reaches data, worked out once per file) → helpers → fetches and actions → API routes
     → collections. Server actions are `action` hops: a call from a client file to a function exported by a
     `server` file or listed in `actions`.
   - `pathsBetween(route, target)`: depth-first, at most 8 hops per path, no file twice on one path, stops after 6
     paths, shortest first; returns the paths and `more: true` when it stopped early.
   - `upstream(target)`: the pages and API routes that reach a collection or API route, with one path each.
   - `gapsOf(route)`: the page's gaps, including `deep-helper` and `deep-component`.
   - `graphEdges(route)`: the hop graph folded onto the nodes the graph draws (page, direct components, API routes,
     collections): an edge between two drawn nodes whenever they connect through hidden hops only (layouts, helpers,
     deeper components), worked out by reachability over the hop graph, not by listing paths, so a busy page loses no
     lines. Each edge keeps whether it crosses.
   - `reaches(route)`: every API route and collection the page's hop graph reaches. `buildStructure`'s `apis` and
     `collections` come from this, so the graph's third column, the MCP answer and *Where used* always agree,
     including targets reached only through deeper components.
4. **Protocol and index API** (`packages/protocol`, MIT; `packages/index/src/index.ts`): types `PathHop`,
   `DataPath`, `PathGap`, `MapSection`, the new `IndexedFile` fields; `ProjectIndex.paths({ route, target })`,
   `ProjectIndex.paths({ collection })` and, for part B, `ProjectIndex.map()`. The index's file list stays private.
5. **Sidecar** (`apps/desktop/sidecar/rpc.ts`): `structure.paths` and, for part B, `structure.map`, answered like
   `structure.get`.
6. *(Part B, below.)*
7. **Screen** (`apps/desktop/src/Structure.tsx`; path parts in a new `StructurePath.tsx`):
   - The graph's edges come from `graphEdges` (step 3) instead of `graphOf`'s guesses, and its third column from
     `reaches`, so every drawn line is a real connection and every lit path has its lines. Lighting a path folds
     its hops onto the drawn nodes the same way.
   - Selecting a collection or API route lights every path from the page to it; a selected component keeps ringing
     what it feeds.
   - Details of a lit path list its hops: name, side, `file:line`, *Open in editor* at that line. The crossing is a
     dashed line in the graph and `⇢` between two hops in Details (not colour alone). A hop with `inBrowser` says
     "runs in the browser".
   - Details of a page get *Not traced*: its gaps with `file:line`, only when it has any.
   - Details of a collection or API route get *Where used*: the pages that reach it, each clickable. Choosing one
     opens that page with the path lit, or the empty state "No path from <page> to <target>" with the page's gaps.
   - *Copy prompt* gets a *Path* section in the same words as the MCP answer (`describe`, `promptFor`).
   - Loading: the graph stays and the path appears when ready. Error: the screen's usual error row.
8. **Open at a line** (`apps/desktop/src-tauri/src/editor.rs`, `apps/desktop/src/editor.ts`): `open_in_editor`
   gets an optional `line: Option<u32>`. macOS: `open "vscode://file<path>:<line>"`, the absolute path
   percent-encoded per segment (spaces, `#`, `%`, `?`, non-ASCII); when `open` exits non-zero (no VS Code), as
   today without the line. Windows: `code.cmd -g <path>:<line>`. Linux: `code -g <path>:<line>`. Other editors open the
   file without the line. The checks of decision 0010 (canonical path inside the project, a file) run first, as now.
9. **MCP** (`packages/mcp/src/index.ts`): no new tool. `rigora_get_structure` gets:
   - `to` (with `route`): a collection slug or API route; one line per path,
     `/products/[slug] → ProductCard (client) ⇢ /api/orders → orders`, at most 6, then `More paths exist.`
   - `collection` (alone): where it is used, one line per page with its shortest path, 50 at a time, then
     `More: cursor N`.
   - `lines: true`: `file:line` after each hop.
   - With `route` alone, the answer adds the page's *Not traced* lines.
   The tool description is updated; the tool count stays the same.
10. **Tests and docs**:
    - Two example-shop assertions change on purpose, because ProductCard POSTs to `/api/orders` and only GET reads
      `orders`: `packages/index/src/index.test.ts` (`/products/[slug]` collections become `["products"]`) and
      `packages/mcp/src/index.test.ts` (only `Collections: products, orders` becomes `Collections: products`; the
      line `API: /api/orders (GET POST) → orders` stays, because it lists the API route's own collections). Every other
      example-shop assertion stays as it is.
    - New fixture `fixtures/data-paths/`: a barrel file, a helper
      of a helper, a template fetch, a POST to a route whose GET reads another collection, a server action called
      from a client component, a client component importing a Payload helper, a component 5 levels deep, an import
      cycle, a `(payload)` catch-all, an ambiguous `/api/${x}` fetch, a route handler that reads through an
      imported helper, a helper barrel, more than 6 paths to one collection, a target reached only 3 levels deep.
    - One exact test on example-shop: `pathsBetween("/products/[slug]", "products")` gives the hops with their
      real lines (checked against the files when writing the test).
    - `formatStructure` with `to`, `collection`, `lines`.
    - `docs/screens/structure.md`: sections *Data paths* and *Not traced*; *What Rigora reads* gets methods,
      template URLs, server actions and barrels (and that Components *Used in* now also counts imports through
      barrels); *Not read yet* gets data passed as props and the depth limits.

### Part B: the map

6. **Map** (new `apps/desktop/src/StructureMap.tsx`, `ProjectIndex.map()` in `paths.ts`), a third option *Map* in the
   top bar's switch next to *Graph* and *List* (*List* stays: the table of every route, without links). Three
   fixed columns, as the graph (decision 0008):
   - **Sections**: pages grouped by their first static URL segment (`/products`, `/blog`; the home page on its
     own). Route groups in brackets and `@slot` folders are skipped; a dynamic first segment (`[locale]`) is skipped
     to the next static one; the `(payload)` group (the admin) is left out. Each section shows its page count.
   - **API routes** and **Collections**.
   - Lines: section → API route when one of its pages fetches it, section → collection when its pages reach it on
     the server, API route → collection. A line from client code to the server is dashed, as on a path.
   - Components are left out; the Components screen shows them.
   - Select a collection: the sections and API routes that reach it light up (`upstream`). Select a section: its
     pages in Details, each opening the Graph for that page. Sections never open in place, so the columns never
     reflow (maintainer, 2026-12-20). Select an API route: the sections that fetch it.
   - A column with more nodes than fit scrolls on its own. Loading, empty and error: as the graph.
   - MCP: `rigora_get_structure` with `map: true`, one line per section,
     `/products (3 pages) → /api/products, products`, 50 at a time, then `More: cursor N`.
   - Tests: section grouping (groups in brackets, `@slot`, `[locale]`, `(payload)`, the home page), lines through
     API routes, `formatStructure` with `map`. Docs: a section *Map*.

## As built (part A)

- Route matching moved to a new `packages/index/src/resolve.ts`, so `structure.ts` and `paths.ts` do not import each
  other; `structure.ts` still exports the same functions.
- `side` on a hop is the side of the code it arrives at (`import ProductCard` is client, a fetch is server).
- In a template URL, `[id]` beats a static segment: `/api/posts/${x}` goes to `[id]`, not `featured`.
- Graph nodes are per component, not per file: a fetch inside `ProductCard` no longer lights `BlogCard` from the
  same file; module-level code counts for every imported component. Components a page does not import from a file
  are no longer drawn.
- Collections keep their old order (the page's own data first, then layouts, then components, then through API
  routes), because Findability takes the first one as a page's CMS collection.
- `ProjectIndex.gaps(route)` was added; `structure.graph` returns the page's gaps with its edges.
- The graph lights every line on some route to the target (not only the 6 listed paths); until `structure.graph`
  answers it shows the page's direct components.
- MCP answers show at most 5 *Not traced* lines, then `and N more not traced`.
- The one-line path formatter is `@rigora/core/paths` (browser-safe subpath), shared by the screen and MCP.
- Reviews: plan reviewed three rounds; code reviewed twice (index; screen, sidecar, MCP, editor), all findings
  fixed. Performance: a 24-file barrel cycle took 113 s per save before the fix, 3 ms after (test with a limit).
- `cargo check` cannot run here (no GTK libraries); `editor.rs` was compiled with `rustc` for the Linux, macOS and
  Windows branches and its unit tests pass. Opening at a line on macOS and Windows is still to be checked by hand.
- No boards: screenshots of each state are the material for acceptance.

## As built (part B)

- Each section carries its own lines (`MapSection.edges`) and what they reach (`reaches`). Lighting walks a
  section's own lines, never merged ones, so a page that only GETs an API route does not light what its POST writes.
  `reaches` equals the page's own `reaches()` (a test checks it on the fixtures).
- An API route's lines are those of the handlers pages call. Handlers no page calls add free lines, owned by no
  section and kept in one group per handler (`StructureMap.free`), each walked on its own when lighting: on example-shop the page POSTs `/api/orders` and the GET that reads `orders` is drawn, but selecting
  `orders` lights no section (*Reached by: none*). An API route can lead to another API route; the map draws that line.
- A section's line stops at the first API route; collections are listed even without lines; `(payload)` API routes
  only when a line touches them; an intercepting folder `(.)photos` counts as `/photos`.
- MCP `map: true`: one line per section from `formatMapSection` (`@rigora/core/paths`, shared with Copy prompt),
  then `API routes:` with one line per API route (`/api/orders → orders; handlers no page calls → products`);
  sections and API lines page together, 50 at a time. Crossings stay
  in route and path answers.
- The Sections and Collections columns scroll with a thin bar on their outer side, so it never covers a line; the
  headless screenshots use overlay scrollbars, so the bars still need a look by hand on Windows and Linux.
- No fixture has an API → API line; it is covered by unit tests only. Its drawing is plain: all API → API lines share
  one vertical right of the API column, so two of them can look joined. Improve when a real project has them (plan 0073).
- The map canvas has a fixed width, as the graph; a narrow window cuts off the Collections column (plan 0073).
- Reviews: code reviewed three times, all MUST findings fixed (merged lines lit paths that did not exist, an ambiguous MCP
  line, free lines merged across handlers). The two points above were left as known limits.

## Files

`packages/protocol/src/index.ts`, `packages/index/src/parse.ts`, `packages/index/src/structure.ts`, new
`packages/index/src/paths.ts` (+ test), `packages/index/src/index.ts`, `apps/desktop/sidecar/rpc.ts`,
`apps/desktop/src/Structure.tsx`, new `apps/desktop/src/StructurePath.tsx`, new `apps/desktop/src/StructureMap.tsx`,
`apps/desktop/src/editor.ts`, `apps/desktop/src-tauri/src/editor.rs`, `packages/mcp/src/index.ts` (+ test), new
`fixtures/data-paths/`, `docs/screens/structure.md`.

## MCP

`rigora_get_structure`, extended as in steps 6 and 9. No new tool (the list in `tools.ts` is already over the
advised 15).

## Decided

1. **Where the path lives**: lit inside the existing graph, with the hops in the Details panel. The builder learns
   the map they already see, and Details already holds file, line and *Open in editor*.
2. **Deeper components**: followed for paths only, up to 4 levels, only along branches that end in data. The graph
   stays one level deep (decision 0008).
3. **The map**: in this plan (part B), on Structure, sections open only in Details.

## Done when

Part A:
- Every state of the path parts (lit path, hops, crossing, *Not traced*, *Where used*, empty, loading, error) has a
  screenshot in light and dark, accepted by the maintainer.
- The maintainer answers the first three questions on a real project using only the screen, and every answer
  matches the code.
- Every hop opens its file at the right line on macOS (and with `code.cmd -g` on Windows); every gap names its file
  and line.
- `rigora_get_structure` with `to`, `collection` and `lines` answers in a few lines, in the same words as the screen.

Part B:
- Screenshots of the map (plain, selected collection, selected section, a large app, empty, error) accepted.
- The maintainer answers the fourth question on a real project using only the map.
- `rigora_get_structure` with `map: true` answers one line per section.

Both: Windows and Linux build and run unchanged; project paths stay `/`-separated; `pnpm guard`, `pnpm typecheck`
and `pnpm test` pass.

## Out of scope

- Issue rules on paths (a client component reaching the database, import cycles, layer boundaries, complexity).
- Ignores that check whether the code changed, tasks with "must not change" and "done when" sections, comparing
  paths before and after a change in Check (decision 0098, later plans).
- Data passed down as props, runtime tracing, drawn architecture diagrams, share cards, animation, a layout engine.
