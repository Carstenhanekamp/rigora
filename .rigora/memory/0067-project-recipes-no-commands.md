# 0067 Project recipes: files and packages only, shown in full before install

Date: 2026-12-15

## Choice
Recipes from `.rigora/recipes/` in the project use the format and validator of Rigora's own recipes (decision 0023), with two fields refused: `exec` and `scripts`. A file with either is listed as refused with the reason and cannot be installed. Files, lines added to files (including `.env.example` names) and packages remain.

Installing a project recipe first shows a confirm dialog with every file it writes, every package (`name@latest`) and the package manager command, and says the recipe comes from the project, not from Rigora. The install itself is the same code as for Rigora's recipes: same key check (exactly the changes shown), same path rules (relative, no `..`, no `.git/`, no `.env` files other than `.env.example`, nothing through a link outside the project), checked when the recipe is loaded and again when it is applied.

A project recipe also may not write files through which a package manager, git hook, editor task, CI or AI tool runs code: `package.json`, `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.*`, `.yarnrc*`, `.yarn/`, `bunfig.toml`, `.husky/`, `lefthook.yml`, `.vscode/`, `.idea/`, `.devcontainer/`, `.claude/`, `.cursor/`, `.mcp.json`, `.github/`, `.gitlab-ci.yml`, in any folder. Refusing them is simpler and safer than a warning. For every recipe, path segments are compared case-insensitively and without trailing dots (APFS, NTFS), `.git` and `node_modules` are refused in any position, and nothing is written under the real `.git` folder even through a link.

A project recipe with the id or name of one of Rigora's recipes is refused: Rigora's wins.

## Why
Anyone who can push to the repository, or whoever made a repo that was cloned, can add a recipe. `exec` is not limited to a fixed list: it runs any tool through `pnpm exec`/`npx` (npx even downloads one), so it would let a repository run a command on the user's machine with one click. `scripts` writes a command into `package.json` that the user later runs without seeing it. Packages also run install scripts, so they are listed one by one in the confirm dialog; that is the click the user makes knowingly.
