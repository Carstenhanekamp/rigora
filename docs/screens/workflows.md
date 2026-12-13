# Werkwijzen

Every change follows the same steps: Ontwerpen, Bouwen, Checken, Testen, Uitrollen. This screen shows, per running feature, which step it is in and what the current step still needs.

## The screen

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
- **Fouten naar Claude** copies a prompt with the failing checks, their place and their last lines of output.
- **Werkwijze als skills**: the skills in `.claude/skills/`, in step order, which Claude Code loads.
- **AGENTS.md voor Codex**: Codex and other tools read the same steps from a block in `AGENTS.md` between `<!-- rigora:workflow:start -->` and `<!-- rigora:workflow:end -->`. *Bijwerken* writes that block from the skills; the rest of the file stays as it is. Rigora does not commit it.

## Where it comes from

- Features and steps: the frontmatter of each plan (`status`, `step`, `branch`).
- Branches, commits, pull requests and CI: Git and GitHub, as on the Git screen.
- Check results: Rigora's cache folder, on this computer only.

## Not yet

Editing the workflow (*Werkwijze bewerken*), the CI workflow file and branch protection come with plan 0013.

## MCP

`rigora_workflow` gives one line per running feature; with `feature` (branch, plan or part of the title) its steps and checklist, with the last lines of a failing check.
