# Pakketten

The quick installer: recipes that add a common piece to a Next.js (+ Payload) project, which of them the project already has, and exactly what installing one would change.

## The screen

- **Cards**: one per recipe, with its category; recipes of the project itself carry an *Eigen* badge. *Geïnstalleerd* when Rigora finds it in the project, otherwise *Installeer*. That button on a card only selects it: the side panel then shows every change, and the *Installeer* button there applies them. *Alles* / *Geïnstalleerd* in the top bar filters the cards.
- **Eigen recept toevoegen**: the last card. A dialog with name, category and steps (one per line) writes a starter `.rigora/recipes/<naam>.json` and opens it in your editor; fill in files and packages there. It never overwrites a file, and refuses the name of one of Rigora's recipes.
- **Recept**: the selected recipe. For one that is not installed, *Stappen* lists every change: files it creates, lines it adds (`.gitignore`, names in `.env.example`), scripts in `package.json`, the package manager command, and what you still do by hand. For an installed one, what Rigora found.
- **Bekijk recept** opens the whole recipe, installed or not: its steps in words, every file with its text, the lines it adds, its packages and commands, and what you do by hand. For a project recipe also *Open in editor*.
- **Installeer** applies exactly that list and then shows how each step went. If the project changed after the list was shown (a file appeared, a package was added), nothing is applied and the new list is shown.
- **Eigen recepten niet geladen**: a project recipe that Rigora does not list, one line each with the reason. The other recipes still show.

## Recipes of the project

Put a recipe in `.rigora/recipes/<id>.json` of the project, in the format below. Anyone who can push to the repository can add or change one, so (decision 0067):

- `exec` and `scripts` are not allowed: a project recipe only creates files, adds lines and installs packages. A file with either is refused.
- It may not write files through which tools run code: `package.json`, `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.*`, `.yarnrc*`, `.yarn/`, `bunfig.toml`, `.husky/`, `lefthook.yml`, `.vscode/`, `.idea/`, `.devcontainer/`, `.claude/`, `.cursor/`, `.mcp.json`, `.github/`, `.gitlab-ci.yml` (in any folder).
- *Installeer* first shows a dialog with every change, the full text of every new file and every added line (hidden characters such as text-direction marks shown as `⟨U+202E⟩`), every package as `name@latest` (whose install scripts run) and the package manager command, and says that the recipe comes from the project, not from Rigora. Nothing happens before *Installeren*.
- The same path rules as for Rigora's recipes, checked when the file is read and again when it is applied. A recipe file that is a link to outside the project is refused.
- A recipe with the id or name of one of Rigora's recipes is refused: Rigora's wins. Two files with the same id: the second is refused.
- A file that is not valid JSON or not a valid recipe is refused with the field that is wrong, and so is one whose path is only wrong once the placeholders are filled in.

## What installing does and does not do

- Creates files that do not exist. A file that exists is never overwritten; the step says it is left alone.
- Adds missing lines to `.gitignore` and missing names to `.env.example` as `NAME=`. Values never go in a file; fill them in at your host or in your own `.env.local`.
- Adds a script to `package.json` only when no script has that name.
- Runs the project's own package manager in the project folder (`pnpm add`, `yarn add`, `bun add` or `npm install`, picked from the lockfile), then any tool step of the recipe through it (`pnpm exec`, `npx`, `yarn`, `bunx`), such as Playwright's browser download. Each is its own step in the list. A failed tool step shows the error and *Opnieuw* runs it again.
- When the package manager fails (offline, not installed), the files stay and the recipe stays installable: a recipe only counts as installed when its packages are in `package.json`. *Installeer* again keeps the existing files and runs only what is missing.
- Never writes through a linked folder that points outside the project, and keeps the line endings (LF or CRLF) of the files it changes.
- Does not commit, does not touch DNS or hosting, and does not edit your existing code. Where a recipe needs that (for example `<RybbitScript />` in the root layout), it is a step to do by hand.

## Recipes

| Recipe | Installed when | Adds |
|---|---|---|
| Sitemap en robots.txt | `next-sitemap`, `app/sitemap.*` or `public/sitemap.xml`, or a `/sitemap.xml` route | `app/sitemap.ts` with the static pages from the index, `app/robots.ts` (blocks `/admin` and `/api`), `NEXT_PUBLIC_SITE_URL` |
| llms.txt | `public/llms.txt` or a `/llms.txt` route | `public/llms.txt` with the project name and the static pages |
| Playwright | `@playwright/test` or `playwright.config.*` | `@playwright/test` (dev), `playwright.config.ts`, `e2e/home.e2e.ts` (run with the project's own dev command), script `test:e2e`, report folders in `.gitignore`, then downloads Chromium (`playwright install chromium`) |
| Rybbit-tracking | `@rybbit/js` or the component | `components/RybbitScript.tsx`, `NEXT_PUBLIC_RYBBIT_SITE_ID`, `NEXT_PUBLIC_RYBBIT_HOST` |

`app/` and `components/` go under `src/` when the project has `src/app`.

## Recipe format

One JSON file per recipe in `recipes/` of the Rigora repository (decision 0023). All fields except `id`, `name` and `category` are optional.

```json
{
  "id": "playwright",
  "name": "Playwright",
  "category": "Testen",
  "detect": { "packages": ["@playwright/test"], "files": ["playwright.config.ts"], "routes": [] },
  "packages": [],
  "devPackages": ["@playwright/test"],
  "scripts": { "test:e2e": "playwright test" },
  "files": [{ "path": "playwright.config.ts", "lines": ["…"] }],
  "append": [{ "path": ".gitignore", "lines": ["/test-results/"] }],
  "env": ["NEXT_PUBLIC_SITE_URL"],
  "exec": [["playwright", "install", "chromium"]],
  "manual": ["Zet <RybbitScript /> in de body van je root layout"],
  "steps": ["Testconfiguratie toevoegen", "Browser downloaden"]
}
```

- `steps` describes the recipe in words for *Bekijk recept*; it does nothing itself.
- Package names are bare names (no versions); env names are upper case. `exec` runs a tool from the recipe's packages after the install; its arguments are plain words (no shell characters).
- Paths are relative with `/`; `..`, `.git` and `node_modules` (in any folder) and `.env` files other than `.env.example` are refused. Names are compared as the file system does: without case and trailing dots, so `.Git/config` counts as `.git/config`. Nothing is written into `.git`, also not through a linked folder.
- Placeholders in paths and lines: `{{src}}` (`src/` or empty), `{{name}}` (from `package.json`), `{{routes}}` (static page routes as a JSON array), `{{routeLinks}}` (the same as a Markdown list), `{{devCommand}}` (`pnpm dev`, `npm run dev`, …).

A new recipe is also imported in `packages/mcp/src/packages.ts`, so it is bundled into the app.

## MCP

`rigora_packages`: one line per recipe (installed or available) with a summary first; project recipes are marked `project`, refused project files get a `refused` line with the reason. With `id`, the list of changes. It does not install: that stays a click in the app.

## Not yet

- Editing a recipe in the app: *Eigen recept toevoegen* opens the file in your editor.
- `exec` and `scripts` in project recipes, and version ranges for packages.
- Payload CMS itself, Semgrep CE and Gitleaks, Claude /security-review and the Cloudflare security audit: these are not files plus packages (a project generator, system tools, AI skills). Beveiliging covers the scanners.
- Uninstalling.
