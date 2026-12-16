# Structuur

A map of a Next.js app: which components a page renders, and which API routes and Payload collections they reach.

## The screen

- **Top bar**: the number of routes, components, API routes and Payload collections, a switch between *Graaf* and *Lijst*, *Alleen gewijzigd*, and *Kopieer opdracht*.
- **Routes**: the pages of the app router in `app/` or `src/app/`, nested under the pages above them, and the API routes under `app/api/`.
- **Graaf**, for a page: the page, the components it and its layouts import, and the API routes and collections those reach. For an API route: the components that fetch it, the route, and the collections it uses. Select a node to see its lines and its details; a selected component also rings the API routes and collections it feeds.
- **Alleen gewijzigd**: shows only routes whose page, a layout around it or a component it imports changed on this branch (since it left the main branch) or is not committed yet. Click again for all routes.
- **Lijst**: all routes in a table, with kind, file and HTTP methods. Click a route to see its graph.
- **Details**: file, props, where a component is used and where it gets data from. *Open in editor* opens the file in VS Code when it is installed, else in the default text editor; it never runs the file. *Kopieer opdracht* copies a prompt with the node and its details, so you can add what you want changed.

The screen follows the project index, so a saved file shows up by itself.

## What Rigora reads

| Link | From |
|---|---|
| Page → component | Imports of the page and its layouts that point to a project file, relative or through `tsconfig.json` `paths` (such as `@/*`). One level deep. |
| Component → API route | `fetch("/api/…")` with a literal URL. Dynamic segments such as `[id]` match any value. |
| Page, component or API route → collection | `collection: "slug"` and `findGlobal({ slug })`, as in Payload's local API (`payload.find({ collection: "orders" })`), in the file itself or in a helper file it imports (a file without components, such as `lib/content.ts`). From a helper only the functions that are imported count, including what they call in the same file. |
| Server or client | A file that starts with `"use client"`. |

Skipped: hidden folders (`.git`, `.next`, `.claude/worktrees`), nested git checkouts. Not read yet: URLs built from variables or template strings with values, server actions, the pages router, parallel and intercepting routes, and `tsconfig.json` files that inherit their `paths` through `extends`.

## For AI tools

`rigora_get_structure` gives the same view in a few lines: without a route, the counts and the route list (50 at a time, then `cursor`); with `route`, its layouts, components, API routes and collections.
