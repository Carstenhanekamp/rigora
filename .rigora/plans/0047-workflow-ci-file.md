---
status: approved
step: done
branch: feat/workflow-ci-file
---

# Plan 0047: CI file from the workflow checks

Approved by the lead as part of the autonomous MVP run. `docs/screens/workflows.md` lists it under Not yet.

## Goal

Rigora writes `.github/workflows/rigora.yml` from the project's own check scripts in the Checken and Testen steps, so GitHub runs the same checks on every pull request.

## Data

- `ciYaml(input)` in `packages/mcp/src/ci.ts`, pure: package manager, lockfile and Node files, `package.json`, the selected scripts and the default branch in, YAML text out (by hand, no dependency).
  - `on: pull_request` and `push` to the default branch; `permissions: contents: read`; one job on `ubuntu-latest`.
  - `actions/checkout@v4`, `actions/setup-node@v4` (pinned by major version as in the repo's own workflows), Node from `.nvmrc`, else `engines.node`, else 22.
  - Install with the package manager from the lockfile: `pnpm install --frozen-lockfile` (after `pnpm/action-setup@v4`), `npm ci`, `yarn install --frozen-lockfile` (Yarn 1) or `--immutable` (Berry, after `corepack enable`), `bun install --frozen-lockfile` (after `oven-sh/setup-bun@v2`).
  - Then one step per check script: `<pm> run <script>`. Only scripts in `package.json` whose name is `\w[\w:.-]*`; `build` only when it is a selected check. No env values, no secrets, nothing that deploys or merges.
  - First line `# Made by Rigora`.
- The scripts: the `script:` checks of the active Checken and Testen steps (by their folder: check/checken, test/testen), in order, without duplicates.
- `readCi(root, branch)`: `synced`, `differs`, `missing`, or `foreign` (the file exists without the first line). `WorkflowOverview.ci` carries the state and the YAML.
- `writeCi(root, branch, shown)`: writes through `writeText`, only that one path. Refuses a foreign file, and refuses when the YAML differs from what the dialog showed (the steps changed meanwhile). No commit (decision 0016).

## Screen

On the Werkwijzen screen, in the card with the skills, under *AGENTS.md voor Codex*: a row *CI-bestand* with a badge (*Gesynchroniseerd*, *Verschilt*, *Ontbreekt*, *Niet van Rigora*) and the button *CI-bestand maken* (missing) or *CI-bestand bijwerken* (differs). It opens a dialog with the path and the exact YAML; *Opslaan* writes it. For a foreign file the dialog says Rigora does not overwrite it and has no *Opslaan*. No button when the steps have no check scripts.

## MCP

`rigora_workflow` adds `ci: in sync`, `ci: missing` or `ci: differs` to its summary line. No new tool.

## Tests

YAML for pnpm, npm and yarn projects; scripts filtered to `package.json`; unsafe names skipped; no `secrets`/`env`; refusal to overwrite a foreign file; the state.

## Docs

`docs/screens/workflows.md`: the CI file; it leaves Not yet.
