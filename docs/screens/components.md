# Components

Every React component and screen of the app in one place, with where each one is used, so you and your AI tools reuse what exists instead of writing it again.

## The screen

- **Top bar**: the number of components and screens, a switch between *All*, *Components* and *Screens*, and *Copy prompt*, which copies a prompt with the selected component, its props, where it is used and its look-alikes; add what you want changed.
- **Cards**: one per component, most used first. A card shows the component as it really looks (see *Live preview*), the file and the number of screens that use it. A screen shows its route and keeps a sketch from the JSX (the outermost HTML tag and the first text).
- **Duplicate**: a dashed orange card is a probable copy of a component that is used more. The number of copies shows next to *Components* in the sidebar.
- **Details**: file, variants, *Preview* (the live preview at the panel's width with the props it used, or why there is none), props with their types, the pages that use it, and *Looks like*: the components it resembles and why. *Open in editor* opens the file; *Show in graph* opens Structure on a page that uses it.

The screen follows the project index, so a saved file shows up by itself.

## What Rigora reads

| What | How |
|---|---|
| Component | A function or arrow function with a capitalised name that returns JSX. |
| Screen | The exported component of a `page` file in the app router. |
| Props | From the inline type, or an interface or type alias in the same file; otherwise the destructured names. |
| Variants | String literals of a `variant` prop: `variant: "primary" \| "secondary"`. |
| Used in | Pages that reach the file through any chain of imports, including their layouts. |
| Looks like | *same props*: the same two or more props (ignoring `className`, `children` and the like) and the same outer tag. *same structure*: the same sequence of HTML tags (five or more, not an `svg`). *different shape*: the same outer tag and one name ends in the other, such as `CtaButton` and `Button`. |

The more used component of a look-alike pair counts as the original; the other is marked *duplicate*. Two that are used equally are both shown as look-alikes, but neither is marked. A group of more than twelve components with the same props or outline is a common pattern (icons, wrappers), not a copy, and is left out.

Skipped: folders that are an app of their own inside a project that is not a monorepo (a `package.json` plus a lockfile, `next.config.*` or `vite.config.*`: sandboxes, example apps), hidden folders and nested git checkouts. A plugin folder with only a `package.json` is read. Adding or removing such a folder's files is seen at the next full index.

Not read yet: prop types imported from another file (only names show).

## Live preview

Rigora bundles each component itself and renders it in a sandboxed frame inside the card (plan 0018, decisions 0017 and 0019). Nothing is written in your repo and the project's dev server is not needed.

- **What is bundled**: the component file with everything it imports, the project's `tsconfig` paths (`@/…`), plain CSS, CSS modules, images and fonts it imports, and the CSS that the pages using it (and their layouts) import. Tailwind v4 (`@import "tailwindcss"`) is compiled with the class names in the component's files.
- **Stand-ins**: `next/link` becomes a plain link that goes nowhere, `next/image` an `<img>`, `next/navigation` and `next/router` a router on `/`, `next/font` the system font, `next/dynamic` a lazy import, `next/head` and `next/script` nothing. Server code (`payload`, `server-only`, `fs` and other Node modules, database clients, `next/headers`) can be imported, but using it fails, so the card falls back to its sketch.
- **Props**: from the first place in the project where the component is used with only literal props (strings, numbers, booleans, text as children). Without such a use, from its props type: strings get the prop name, a string union its first value, arrays `[]`, required booleans `false`, `children` a word. *Preview* says which.
- **Page around it**: the component is wrapped in the literal `className` of the outermost element of the first page that uses it and of that page's layouts, so CSS such as `.pg-features .card` applies.
- **Sandbox**: the frame has no access to the app, your files or the network (a CSP that blocks every request). The bundle only reads files inside the project, or inside the Git checkout around it for monorepos; an import from elsewhere fails the build. A component that fails or does not answer within 8 seconds shows its sketch. A render that never answered, for example because it froze the app, is not started again by itself: the panel shows *Render did not finish* with *Render*.
- **When**: a card is built when it scrolls into view, two at a time, and kept until one of its project files changes; a failed build is tried again next time. Cards scrolled away drop their frame. While a card's preview is on its way its sketch pulses, and the top bar shows *previews 12 of 18*: the cards that came into view and how many of them have rendered or failed (plan 0065).
- **No preview**: screens (they keep their sketch), async server components, components that are not exported, and components whose bundle or render fails. The detail panel names the reason; *Build failed* and *Render failed* add the error.

Known limits: page classes set through an expression (`className={cn(...)}`) and CSS that depends on deeper nesting are missing, images from `public/` (`/logo.png`) do not load, packages that need Sass or other loaders fail to bundle, and Tailwind `@plugin` and `@config` are left out (their utilities and variants are missing; the rest compiles). PostCSS config is never run. A component that loops forever while rendering can still freeze the window, because the frame shares the app's process.

## For AI tools

`rigora_list_components` gives the same list in a few lines: the counts, then one line per component with its file, the number of pages that use it and, once the app has tried, `renders` or `no preview, <reason>` (50 at a time, then `cursor`). `duplicates: true` lists only probable copies. With `name`, it gives the props with types, variants, the pages that use it, its look-alikes and the preview: the props it renders with, or the error.

## Real page

A screen's details have *Show real page*. Only after that click, Rigora starts the project's own dev script (`dev`, `develop` or `start:dev` from `package.json`, with the package manager of the lockfile), waits until it answers and shows the route live, scaled to the panel. *Cancel* stops the start. A dev server of the project that already runs (on the port in the script or 3000–3003) is used instead; Rigora recognises it by up to three files from `public/` that are not template files (`next.svg`, favicons and the like). Without such files it always starts its own.

A dynamic route such as `/blog/[slug]` gets the first matching link on `/`, on `/blog` or in `/sitemap.xml`. Without one, the panel says so. A page that forbids frames shows its address instead.

Rigora stops a server it started when you open another project or quit the app, and never one it did not start. A missing dev script, a port in use or a server that stops shows a short message with *Try again*. Rigora takes no screenshots in the background. Decision 0020.
