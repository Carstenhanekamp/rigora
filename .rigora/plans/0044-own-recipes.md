---
status: approved
step: done
branch: feat/own-recipes
---

# Plan 0044: Own recipes

Approved by the lead as part of building the designed boards (board Pakketten: *Eigen recept toevoegen* and *Bekijk recept*).

## Goal

Pakketten also lists the project's own recipes from `.rigora/recipes/*.json`, can start a new one, and shows any recipe in full before it is installed.

## Data

- `projectRecipes(root)` in `packages/mcp/src/packages.ts` reads `.rigora/recipes/*.json` with the same `checkRecipe` as Rigora's own recipes. `checkRecipe` now also checks paths (files, append, detect) when it loads a recipe, and names the field that is wrong.
- Refused, one line each with the reason (`PackagesOverview.refused`), the rest still shows: a file that is not valid JSON or not a valid recipe, a file through a link outside the project, a recipe with `exec` or `scripts` (decision 0066), a recipe with the id or name of one of Rigora's (Rigora's wins), a second file with the same id.
- `RecipeStatus.file` marks a project recipe; `RecipeStatus.detail` has what the recipe does (its `steps` in words, files with their text, lines it adds, packages, commands, by hand) for *Bekijk recept*, for installed recipes too.
- New optional recipe field `steps`: what the recipe does in words.
- `addRecipe(root, { name, category, steps })` writes a starter `.rigora/recipes/<slug>.json` exclusively (never over a file), refuses a name of one of Rigora's recipes; sidecar call `packages.add`.
- Install, the key check and the path checks are unchanged and apply to project recipes too.

## Screen

- Cards: an *Eigen* badge on project recipes; after the cards an *Eigen recept toevoegen* card that opens a dialog (name, category, steps) and then opens the new file in the editor.
- Refused files: a card with one line each above the cards.
- *Bekijk recept*: a dialog with the recipe's steps, files, packages and commands, plus *Open in editor* for a project recipe.
- *Installeer* on a project recipe first opens a confirm dialog: every file it writes, every package (`name@latest`) and every command, with the line that the recipe comes from the project and not from Rigora; primary button *Installeren*.

## MCP

`rigora_packages` lists project recipes in the same list, marked `project`, and the refused files. No new tool.

## Tests

Validation (good, bad, path escape, exec/scripts refused, clash), listing with project recipes and refused files, install of a project recipe, the exclusive write of `addRecipe`.

## Docs

`docs/screens/packages.md`.

## Out of scope

- Editing a recipe in the app (the file is opened in the editor).
- `exec` and `scripts` in project recipes.
- Version ranges for packages (bare names, as for Rigora's recipes).
