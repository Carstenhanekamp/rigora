---
status: approved
step: done
branch: feat/git-preview
---

# Plan 0038: Git screen, previews, diff and failed build

Self-approved under the autonomous run.

## Goal

Close the last gaps between the Git screen and its board: the *Preview* column in Branches, *Bekijk diff* and *Naar Claude* on the selected commit, and the *Build mislukt* card.

## Steps

1. Adapter: `readGitHub` also reads the newest 50 GitHub deployments in one `gh api graphql` call (through the same cached runner, so at most once a minute). `previewsOf` keeps the ones with an `https` environment URL (the app opens only those), state success or inactive, and a non-production environment. `readGitOverview` gives each branch the newest one whose commit is the branch head or a commit on its lane, or whose ref is the branch (decision 0056).
2. Adapter: `readCommitDiff(root, hash)` runs `git show --stat --patch` against the first parent; `cutDiff` keeps the first 1500 lines and cuts lines at 500 characters, and says how many lines were left out.
3. Sidecar: `git.diff {hash}`.
4. Screen:
   - Branches gets a *Preview* column: *productie* on the default branch, *staging* on `staging`, *bekijk* (opens the address) on a branch with a preview, otherwise a dash.
   - The selected commit gets *Bekijk diff* (opens the diff under the commit, monospace, added and removed lines in colour, a note when it was cut) and *Naar Claude*: a task to review that commit for bugs (decision 0057). While the task is Claude's the button is a task chip.
   - *Build mislukt · <branch>* card under Branches for the newest branch whose CI failed: the log excerpt with the CI log view from Issues, and *Naar Claude* with the same prompt and issue key as that CI issue on Issues, so the chip shows on both screens.
5. MCP: `rigora_git` adds `preview <url>` to a branch line.
6. Tests: `previewsOf` and the join on a branch, `cutDiff`, `readCommitDiff` on a temporary repository, `formatGit` with a preview. Docs: `docs/screens/git.md`.

## Done when

Typecheck, tests and guard pass; the docs page says where previews come from.

## Out of scope

Preview addresses from hosts that post no GitHub deployment (a Coolify PR comment, commit status links that point at a dashboard), cards for more than one failed branch (Issues lists them all), opening a commit on GitHub.
