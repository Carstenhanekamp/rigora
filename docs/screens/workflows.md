# Werkwijzen

Every change follows the same steps: Ontwerpen, Bouwen, Checken, Testen, Uitrollen. This screen shows, per running feature, which step it is in and what the current step still needs.

## The screen

- **Nieuwe feature** asks for a name, then makes the branch `feature/<name>` from GitHub's copy of the default branch (the local one when there is no remote), switches to it, and writes a plan in `.rigora/plans` (`status: draft`, `step: design`, `branch:`) to fill in on Geheugen. With uncommitted changes it refuses (*Commit of stash eerst je wijzigingen*), so the last feature's plan never moves along unnoticed. Nothing is committed or pushed (decision 0052).
- **Lopende features**: the plans in `.rigora/plans/` whose branch has commits that are not on the default branch, has an open pull request, or is still in design or build. Merged features drop off.
- **Stappen**: done steps are dark, the current one is outlined. Notes say whether the plan is approved, how many commits the branch has, how many checks are open, and the pull request.
- **Checklist of the current step**:

| Step | Checks |
|---|---|
| Ontwerpen | plan approved |
| Bouwen | own branch, commits |
| Checken | the project's `lint` and `typecheck` scripts, CI of the branch, review of the diff (by you) |
| Testen | the `test` and `e2e` scripts, CI, by hand on staging (by you) |
| Uitrollen | pull request, CI, merge (a click on Git) |

- **Draai checks opnieuw** runs those scripts with the project's package manager (pnpm, yarn, bun or npm), one after another. It only runs when the feature's branch is checked out, because the scripts check what is in the working tree. A result counts for that commit; after a new commit the check is *niet gedraaid* again. The scripts check the working tree, so a run with uncommitted changes says *met lokale wijzigingen*. Only one run per project goes at a time.
- **Kopieer opdracht** copies a prompt with the failing checks, their place and their last lines of output. Paste it in the Claude Code session on the feature's branch; a task would start from the default branch.
- **Werkwijze als skills**: the skills in `.claude/skills/`, in step order, which Claude Code loads.
- **AGENTS.md voor Codex**: Codex and other tools read the same steps from a block in `AGENTS.md` between `<!-- rigora:workflow:start -->` and `<!-- rigora:workflow:end -->`. *Bijwerken* writes that block from the skills; the rest of the file stays as it is. Rigora does not commit it.
- **CI-bestand**: GitHub runs the same checks on every pull request and every push to the default branch through `.github/workflows/rigora.yml` (plan 0047). *CI-bestand maken* (or *bijwerken* when the file differs) shows the exact file and its path; **Opslaan** writes it, and nothing else, without a commit. The file holds one job on `ubuntu-latest`: checkout, Node (from `.nvmrc`, else `engines.node` in `package.json` when it is a plain version range, else 22), the install of the project's package manager with a frozen lockfile (`pnpm install --frozen-lockfile`, `npm ci`, `yarn install --frozen-lockfile` or `--immutable`, `bun install --frozen-lockfile`; an npm project without `package-lock.json` gets `npm install`, which is not frozen), then one step per script check of the active Checken and Testen steps (`<pm> run <script>`). Only scripts that `package.json` has, with a plain name; `build` only when it is one of those checks. No secrets or env values, nothing that deploys or merges. Rigora only overwrites a file whose first line is `# Made by Rigora`; another `rigora.yml` shows *Niet van Rigora* and stays as it is. A project in a subfolder of its repository (`site`) gets a file of its own in the top folder, the only place GitHub reads: `.github/workflows/rigora-site.yml`. Its checks run in that subfolder (decision 0079). Without saved steps, or when Checken and Testen have no script from `package.json`, there is no file to make and the row says which of the two it is.

## Where it comes from

- Features and steps: the frontmatter of each plan (`status`, `step`, `branch`).
- Branches, commits, pull requests and CI: Git and GitHub, as on the Git screen.
- Check results: Rigora's cache folder, on this computer only.
- CI file: the checks in the skills, `package.json`, the lockfile and `.nvmrc`; the default branch from Git.

## Werkwijze bewerken

*Bewerk werkwijze* in the top bar, or *Bewerken* on the skills card, opens the editor (plan 0013). Steps are on the left: pick one, move it up or down, or add one. In the middle you edit the selected step:

- **Naam** and **Wanneer**: the title of the skill and its `description`, which tells Claude Code when to load it.
- **Actief**: a step that is off keeps its folder, gets `disable-model-invocation: true` so Claude Code no longer loads it by itself (you can still start it with `/<name>`), and is left out of `AGENTS.md`.
- **Wat Claude doet**: the rules, as a numbered list.
- **Checks**: the project's own scripts (with its package manager), Semgrep, Gitleaks, OSV-Scanner, Claude `/security-review` and review by you.
- **Als een check faalt**: repair it and run the checks again (at most 1 to 3 times), block, or warn. This rule is written in the skill itself, so the AI follows it without Rigora.
- **Goedkeuring nodig**: Claude waits for you before the next step.

The right side shows the `SKILL.md` that comes out. Text in a skill that the editor does not know (other sections or frontmatter keys) is kept. A skill whose text is more than a title and a numbered list (paragraphs, sub-bullets, code) keeps that text as it is; its rules are then not shown as separate lines.

**Opslaan** writes the changed `SKILL.md` files, the order (`workflow.order` in `.rigora/config.json`) and the block in `AGENTS.md`. It does not commit: the files show up as changes on Git and go in with your next commit, through a branch and a pull request. If a skill changed outside the app since you opened it, saving refuses and asks you to reload. Unsaved changes stay when you switch pages; **Herstellen** throws them away.

A project without skills starts with *Begin met de standaard werkwijze*: the five steps Ontwerpen, Bouwen, Checken, Testen and Uitrollen, with the project's own scripts as checks, from the template that fits the project.

### Sjabloon

Under the steps, **Sjabloon** picks the checks per kind of project (plan 0045). A template only uses scripts that the project's `package.json` has:

| Template | Checks |
|---|---|
| Next.js + Payload | `generate:types` and typecheck in Bouwen; typecheck, lint and `build` in Checken (then a failing check warns: a build often fails on a missing env variable, and the agent must not change code for that); `test` and `e2e` in Testen |
| Alleen frontend | the same without `generate:types` |
| API-service | typecheck and lint in Checken, `test` in Testen; no `build`, no e2e |

The scans in Checken and *Review door jou* in Uitrollen are in every template. The default comes from the project index: Payload gives Next.js + Payload, Next.js without Payload gives Alleen frontend, anything else API-service.

A template only changes the checks of the five known steps (Ontwerpen to Uitrollen, or design to ship); names, rules, *Wanneer*, *Actief*, the fail rule, approval and other steps stay. Only a step that gets `build` also gets *Waarschuwen* and the rule about a missing env variable. A workflow without `build` still counts as its frontend template. It changes the editor, not the files: **Opslaan** writes it, **Herstellen** undoes it. When your steps have their own checks (they match no template, shown as *Eigen checks*), picking a template asks first.

## Not yet

Env values or secrets in the CI file (a `build` that needs them fails there), running `build` and `generate:types` from *Draai checks opnieuw* (they are instructions in the SKILL.md for the agent only), deleting a step (turn it off, or delete its folder by hand).

## MCP

`rigora_workflow` gives one line per running feature, after a summary that names the template the skills follow (or *none, own checks*) and whether the CI file is there and matches the checks (`ci: in sync`, `ci: missing`, `ci: differs`); with `feature` (branch, plan or part of the title) its steps and checklist, with the last lines of a failing check.
