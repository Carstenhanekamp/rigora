---
status: approved
step: check
branch: feat/git-board-pass
---

# Plan 0031: Git board pass

Self-approved under the autonomous run.

## Goal

Close the gaps between the Git screen and its board: *Nieuwe branch*, hiding lanes in the graph, and environment and pull request labels on the graph.

## Steps

1. Adapter: `createBranch(root, name, from)` in `packages/adapters/src/git.ts`. The name is checked with `git check-ref-format --branch`; then `git switch -c <name> <from>`. Local only, never pushed. Uncommitted changes go along to the new branch (git refuses when they would be overwritten).
2. Sidecar: `git.branch` with `name`; it starts from the default branch the overview reads.
3. Screen:
   - *Nieuwe branch* (primary) in the top bar opens a dialog: name, *Vanaf main*, *Maken*. After success the screen reads Git again.
   - Each lane except the default branch and `staging` gets an eye button, *Verberg <branch> in de graaf*. Hidden lanes are listed under the graph as *Verborgen in de graaf* chips (click shows one again) with *Alles tonen*. The choice is kept per project in `localStorage`.
   - Labels over the newest commit of a lane: *Productie* on the default branch, *Staging* on `staging`, *PR #n* on a branch with a pull request, in the lane colour.
4. Tests: `createBranch` on a temporary repository (creates and switches, refuses a bad name). Docs: `docs/screens/git.md`.

## MCP

None new: Claude Code and other clients run `git switch -c` themselves. `rigora_git` already shows the new branch.

## Done when

The steps above work in the preview, typecheck, tests and guard pass, and the docs page says what *Nieuwe branch* does.

## Out of scope

The *Preview* column in Branches (needs preview addresses per branch from the hosts), pushing the new branch, choosing another start branch, the diff of a commit.
