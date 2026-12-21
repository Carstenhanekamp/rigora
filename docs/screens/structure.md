# Structure

A map of a Next.js app: which components a page renders, which API routes and Payload collections they reach, and the path the data takes to get there.

## The screen

- **Top bar**: the number of routes, components, API routes and Payload collections, a switch between *Graph*, *List* and *Map*, *Changed only* (not on the map), and *Copy prompt*.
- **Routes**: the pages of the app router in `app/` or `src/app/`, nested under the pages above them, and the API routes under `app/api/`.
- **Graph**, for a page: the page, the components it and its layouts import, and the API routes and collections it reaches. For an API route: the components that fetch it, the route, and the collections it uses. Every line is a real connection, also when it runs through files the graph does not draw (layouts, helpers, deeper components). Select a node to see its lines and its details; a selected component also rings the API routes and collections it feeds.
- **Changed only**: shows only routes whose page, a layout around it or a component it imports changed on this branch (since it left the main branch) or is not committed yet. Click again for all routes.
- **List**: all routes in a table, with kind, file and HTTP methods. Click a route to see its graph.
- **Details**: file, props, where a component is used and where it gets data from. *Open in editor* opens the file in VS Code when it is installed, else in the default text editor; it never runs the file. *Copy prompt* copies a prompt with the node and its details, so you can add what you want changed.

The screen follows the project index, so a saved file shows up by itself.

## Data paths

Select a collection or API route on a page's graph and the paths from the page to it light up.

- **Details** lists each path hop by hop: what the hop reaches, its side (server or client) and the `file:line` it is written on. Click the line to open the file there (VS Code only; other editors open the file). Up to 6 paths, shortest first, then *More paths exist.*
- **Browser to server**: a fetch or server action called from client code crosses from the browser to the server. The graph draws that line dashed; Details marks the hop with `⇢` instead of `→`.
- **Runs in the browser**: a client component that calls Payload itself, or through a helper, says so on that hop.
- **Where used**: the pages and API routes that reach the selected collection or API route. Choose one to open it with the path lit.
- **No path**: when the page does not reach the target, Details says *No path from \<page\> to \<target\>* and lists what Rigora could not follow on the page.
- **Copy prompt** adds a *Path* section: one line per lit path, in the same words as `rigora_get_structure`.

On `/products/[slug]` in `fixtures/example-shop`, selecting `/api/orders` shows:

```
/products/[slug]
→ ProductCard               client               app/(shop)/products/[slug]/page.tsx:1
⇢ POST /api/orders          browser to server    components/ProductCard.tsx:6
```

The page does not reach `orders`, so the graph does not draw it; asking for it through *Where used* or `rigora_get_structure` gives *No path*: ProductCard only POSTs to `/api/orders`, and only the GET handler reads `orders`.

## Map

*Map* shows the whole app in three columns: sections, API routes and collections. Components are left out; the Components screen shows them.

- **Sections**: pages grouped by the first static segment of their URL (`/products`, `/blog`), with the number of pages. The home page is the section `/`. Route groups in brackets, `@slot` folders and dynamic segments such as `[locale]` are skipped to the next static segment; the Payload admin is left out.
- **Lines**: a section to an API route its pages fetch, a section to a collection its pages reach without an API route, an API route to a collection or to another API route. A line from client code to the server is dashed, as on a path. An API route's lines follow the handlers the pages call: if a page only POSTs to `/api/orders` and only its GET reads `orders`, the line from `/api/orders` to `orders` belongs to the GET, and selecting `orders` does not light that page. Handlers no page calls still draw their lines; they light no section.
- **Select** a collection or API route to light the sections that reach it; Details lists them under *Reached by*. Select a section to see its pages and what it reaches; click a page to open its graph.
- A column with more nodes than fit scrolls on its own.

## Not traced

Details of a page lists what Rigora sees on the page's files but cannot follow, each with `file:line`. It only shows when there is something to list. Rigora shows these instead of drawing a clean line it cannot back up.

- **URL not read**: a fetch whose URL is fully variable (`fetch(url)`), points outside the app (`https://…`), or matches several API routes equally well (`/api/${x}` against `/api/orders` and `/api/search`).
- **Helper of a helper**: a helper that calls another helper with data calls below it. Rigora follows one helper level.
- **Component too deep**: a component more than 4 levels below the page that still has data below it.

## What Rigora reads

| Link | From |
|---|---|
| Page → component | Imports of the page and its layouts that point to a project file, relative or through `tsconfig.json` `paths` (such as `@/*`). Re-exports count as imports, so a barrel file (`components/index.ts` with `export … from`) does not end the chain; *Used in*, here and on Components, also counts imports through barrels. The graph shows one level; paths follow components up to 4 levels deep, only where data lies below. |
| Component → API route | `fetch("/api/…")` with its HTTP method (`method: "POST"`, else GET). A template URL keeps its fixed parts (`/api/products/${id}` reads as `/api/products/*`). Dynamic segments such as `[id]` match any value. When several routes match, the most specific wins (fixed segments before `[id]` before `[...slug]`); a tie becomes *Not traced*. A catch-all in the `(payload)` route group is Payload's REST API, shown as `Payload REST: <slug>`, and only takes URLs no other route matches. |
| API route → collection | The route's handler for the fetch's method (`GET`, `POST`), and the helpers that handler imports. When the route has no handler for that method, the whole file counts. |
| Page, component or API route → collection | `collection: "slug"` and `findGlobal({ slug })`, as in Payload's local API (`payload.find({ collection: "orders" })`), in the file itself or in a helper file it imports (a file without components, such as `lib/content.ts`). From a helper only the functions that are imported count, including what they call in the same file. Helpers re-exported through a barrel are followed to the file that defines them. |
| Client component → server action | A call to a function from a file that starts with `"use server"`, or to an exported function whose body starts with `"use server"`. |
| Server or client | A file that starts with `"use client"`. Everything it imports runs in the browser too. |

Skipped: hidden folders (`.git`, `.next`, `.claude/worktrees`), nested git checkouts.

Not read yet: data passed down as props (a path ends at the file that loads the data, not the component that shows it), components more than 4 levels below a page, paths longer than 8 hops, more than 6 paths between one page and one target, the pages router, parallel and intercepting routes, and `tsconfig.json` files that inherit their `paths` through `extends`.

## For AI tools

`rigora_get_structure` gives the same view in a few lines: without a route, the counts and the route list (50 at a time, then `cursor`); with `route`, its layouts, components, API routes and collections, then a `Not traced:` line per gap.

- `to` (with `route`): a collection slug or API route; one line per path, at most 6, then `More paths exist.`

  ```
  /products/[slug] → ProductCard (client) ⇢ /api/orders
  ```

- `collection` (alone): a collection slug or API route; the pages and API routes that reach it, each with its shortest path, 50 at a time, then `More: cursor N`.

  ```
  /api/orders · reached from 1 route
  /shop → OrderButton (client) ⇢ /api/orders
  ```

- `lines: true` (with `to` or `collection`): `file:line` after each hop.

  ```
  /products/[slug] → getProduct app/(shop)/products/[slug]/page.tsx:2 → products lib/shop.ts:6
  ```

- `map: true` (alone): the map. One line per section with the API routes and collections its pages reach (also those behind an API route), then one line per API route with what the handlers pages call reach, and after `handlers no page calls` what only the other handlers reach; 50 lines at a time, then `More: cursor N`.

  ```
  5 sections · 5 API routes · 9 collections
  /shop (1 page) · API routes: /api/[...slug], /api/orders · collections: carts, feedback, orders, subscribers, tags
  API routes:
  /api/orders → orders; handlers no page calls → products
  /api/search (no page calls it) → posts
  ```
