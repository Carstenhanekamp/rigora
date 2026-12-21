---
status: approved
step: build
branch: claude/rigora-improvement-audit-ed88d0
---

# Plan 0068: The loop from scan to live

## Goal

Someone who does not read code can follow one problem from *found* to *live* in Rigora: what was checked and what was not, what the problem is, what Claude will do, what changed, how we know it works, and what is left after the merge.

Source: the loop review of 14 findings and 12 small fixes, approved by the maintainer.

## Steps

1. **Honest scans.** A failed scan never reads as "nothing found". Each scanner has its own card, reason and *Try again*. The worst problems come first. The 12 small fixes.
2. **Checks and explanations.** A *Checks* tab on Issues, one *Install and scan* button, issue rows that open in place, a leaked key as two tasks (yours and Claude's), and one link that opens exactly that issue or task.
3. **Send and Fix page.** A window before sending two or more issues; a page per fix with what changed, how we know, the diff and *Ask for a change*.
4. **Merge and after.** A merge window that merges only the checked commit, a merged stage with *Update folder*, a *Merged* tab and three cards on Git.
5. **Plan first.** Claude reads, writes a plan and stops; the user builds, changes or stops it.

## Files

- `packages/protocol`: optional fields on `Issue`, `ClaudeTask`, `GitBranch`, `CheckRow`
- `packages/core/src/issues.ts`: order, one key per CI run, one row per leaked key
- `packages/adapters`: `git.ts` (update, diff of a branch), `github.ts` (merged pull requests, merge)
- `packages/mcp`: `tasks.ts`, `mergedTasks.ts`, `runTask.ts`, `verifyTask.ts`, `planTask.ts`, `mergeTask.ts`, `projectChecks.ts`
- `apps/desktop/src`: `Checks.tsx`, `Fix.tsx`, `Merged.tsx`, `SendWindow.tsx`, `issueText.ts`, `merged.ts`, `parts.tsx`, and the screens that link to them

## MCP

- `rigora_task`: `changed` (what changed, in plain words) with `done`
- `rigora_list_issues`: says which checks did not run, so an empty list is not read as "clean"
- No tool merges, updates the folder or approves a plan: those stay clicks in the app

## Done when

- A project with a failed or missing scanner never shows "no issues" or "nothing open" without saying what was not checked.
- A merge stops when the pull request has a commit that Rigora did not check.
- *Update folder* never writes over a file with unsaved changes, and never changes a folder with commits of its own.
- `pnpm guard`, `pnpm typecheck` and `pnpm test` are green, and the docs pages match.

## Out of scope

- Automatic merging, and merging from an MCP client
- Undoing a merge
- An AI call to explain an issue: the explanations are fixed texts
