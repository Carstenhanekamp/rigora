# Componenten

Every React component and screen of the app in one place, with where each one is used, so you and your AI tools reuse what exists instead of writing it again.

## The screen

- **Top bar**: the number of components and screens, and a switch between *Alles*, *Componenten* and *Schermen*.
- **Cards**: one per component, most used first. A card shows a sketch from the JSX (the outermost HTML tag and the first text), the file and the number of screens that use it. A screen shows its route.
- **Dubbel**: a dashed orange card is a probable copy of a component that is used more. The number of copies shows next to *Componenten* in the sidebar.
- **Details**: file, variants, props with their types, the pages that use it, and *Lijkt op*: the components it resembles and why. *Open in editor* opens the file; *Toon in graaf* opens Structuur on a page that uses it.

The screen follows the project index, so a saved file shows up by itself.

## What Rigora reads

| What | How |
|---|---|
| Component | A function or arrow function with a capitalised name that returns JSX. |
| Screen | The exported component of a `page` file in the app router. |
| Props | From the inline type, or an interface or type alias in the same file; otherwise the destructured names. |
| Variants | String literals of a `variant` prop: `variant: "primary" \| "secondary"`. |
| Used in | Pages that reach the file through any chain of imports, including their layouts. |
| Lijkt op | *zelfde props*: the same two or more props (ignoring `className`, `children` and the like) and the same outer tag. *zelfde opbouw*: the same sequence of HTML tags (five or more, not an `svg`). *andere vorm*: the same outer tag and one name ends in the other, such as `CtaButton` and `Button`. |

The more used component of a look-alike pair counts as the original; the other is marked *dubbel*. Two that are used equally are both shown as look-alikes, but neither is marked. A group of more than twelve components with the same props or outline is a common pattern (icons, wrappers), not a copy, and is left out.

Skipped: folders that are an app of their own inside a project that is not a monorepo (a `package.json` plus a lockfile, `next.config.*` or `vite.config.*`: sandboxes, example apps), hidden folders and nested git checkouts. A plugin folder with only a `package.json` is read. Adding or removing such a folder's files is seen at the next full index.

Not read yet: prop types imported from another file (only names show), live previews of components.

## For AI tools

`rigora_list_components` gives the same list in a few lines: the counts, then one line per component with its file and the number of pages that use it (50 at a time, then `cursor`). `duplicates: true` lists only probable copies. With `name`, it gives the props with types, variants, the pages that use it and its look-alikes.

## Echte pagina

A screen's details have *Toon echte pagina*. Only after that click, Rigora starts the project's own dev script (`dev`, `develop` or `start:dev` from `package.json`, with the package manager of the lockfile), waits until it answers and shows the route live, scaled to the panel. *Annuleren* stops the start. A dev server of the project that already runs (on the port in the script or 3000–3003) is used instead; Rigora recognises it by up to three files from `public/` that are not template files (`next.svg`, favicons and the like). Without such files it always starts its own.

A dynamic route such as `/blog/[slug]` gets the first matching link on `/`, on `/blog` or in `/sitemap.xml`. Without one, the panel says so. A page that forbids frames shows its address instead.

Rigora stops a server it started when you open another project or quit the app, and never one it did not start. A missing dev script, a port in use or a server that stops shows a short message with *Opnieuw*. Rigora takes no screenshots in the background. Decision 0020.
