---
status: approved
step: ship
branch: feat/packages
---

# Plan 0022: Pakketten (quick installer)

Approved in advance by the maintainer (v2 slice "quick installer", project document 4.4). Board: `project/Pakketten.dc.html`.

## Goal

A screen with recipes that add a common piece to a Next.js (+ Payload) project: which ones the project already has, and for the rest exactly what installing would change. Nothing changes before the user clicks *Installeer*.

## Recipe format

One JSON file per recipe in `recipes/` (data, no code; decision 0023):

- `id`, `name`, `category` (the card's label)
- `detect`: `packages` (in `dependencies`/`devDependencies`), `files` and `routes` (from the index); any hit counts as installed
- `packages`, `devPackages`: added with the project's own package manager (lockfile decides: pnpm, yarn, bun or npm)
- `scripts`: added to `package.json`; a script with that name already there stays
- `files`: `{ path, lines }`, created only when the file does not exist; never overwritten
- `append`: `{ path, lines }`, lines added when missing (`.gitignore`)
- `env`: names only, added as `NAME=` to `.env.example`; values never go in a file
- `exec`: a tool of the recipe's packages, run after the install with the package manager (`pnpm exec`, `npx`, `yarn`, `bunx`), as its own step; *Opnieuw* when it fails (maintainer: Playwright downloads Chromium as part of the install)
- `manual`: what the user (or their AI) still does by hand

Placeholders in paths and lines: `{{src}}` (`src/` when the app lives in `src/app`), `{{name}}`, `{{routes}}` (static page routes from the index as a JSON array), `{{routeLinks}}` (the same as a Markdown list).

## Recipes

Sitemap en robots.txt, llms.txt, Playwright, Rybbit-tracking.

## Steps

1. `packages/mcp/src/packages.ts`: load and validate the recipes, detect, plan (the list of changes with a key), apply (files, append, scripts, then the package manager).
2. Sidecar: `packages.get`, `packages.install({ id, key })`. Install plans again and refuses when the key differs from what the user saw.
3. MCP: `rigora_packages`, read-only: a summary line and one line per recipe; with `id`, its changes. Installing stays a click in the app.
4. Screen `apps/desktop/src/Packages.tsx`: cards with *Installeer* (selects the card; the panel shows the changes and has the button that applies them, maintainer 2026-12-13), filter Alles/Geïnstalleerd, side panel with the steps, *Installeer* and *Bekijk recept* (the file contents). Loading, empty and error states.
5. Tests against temp fixture projects; docs `docs/screens/packages.md`.

## Out of scope

- *Eigen recept toevoegen* (project recipes): later, with the same format from `.rigora/recipes/`.
- Recipes from the board that are not files plus packages: Payload CMS itself (create-payload-app is a project generator), Semgrep CE and Gitleaks (system tools; Beveiliging says how to install them), Claude /security-review and the Cloudflare audit (AI skills, third-party text).
- Editing existing code (adding `<RybbitScript />` to a layout): a manual step.
- Uninstall, commits.

## Done when

- [x] Recipes, detection, plan and apply with tests (fake package manager)
- [x] `rigora_packages`
- [x] Screen with loading, empty and error states
- [x] Docs page
