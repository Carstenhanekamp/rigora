---
status: approved
step: build
branch: claude/agent-first
---

# Plan 0070: Agent first, Rigora shows and judges

## Goal

The user does the work with the AI agent they already use, in their own session, in their own words. Rigora never starts an AI that writes code. It shows what is wrong, checks what the agent did, and makes fixes only where no AI is needed.

Source: a pull request from a background run that started from an old local default branch. Claude copied the whole tree of the right branch into one commit to get around the blocked `checkout`. The pull request showed 892 changed files for a change of 3, and Rigora's checks still passed, because they compared against the same wrong base.

## Decisions (one file each in `.rigora/memory/` when built)

- Rigora starts no AI that writes code. The user's agent does the work and reports through MCP.
- The agent learns the way of working from the MCP server's instructions, which every client gets when it connects. No skill file in the user's project.
- *Apply fix* only for fixes without AI: a package upgrade to the version that fixes a known leak.
- Rigora compares with the branch a pull request goes into, read from GitHub, never with a guessed default.

## Steps

Each step is its own pull request, in this order.

1. **The right base branch.** Ask the remote for its default branch (`git ls-remote --symref origin HEAD`, which also fixes a stale local `origin/HEAD`). A project can set `"base"` in `.rigora/config.json`. Every screen and task that starts from the default branch uses it.
2. **`rigora_check`, the judge.** A new MCP tool: Rigora's checks on the agent's last commit (install, lint, typecheck, test, build, and whether the problems are gone), against the base of its pull request, or the base from step 1 without one. It stops, and says why, instead of passing when:
   - the pull request goes into another branch than the one it is compared with;
   - the agent's folder has changes that are not committed, or commits that are not pushed;
   - the change touches far more files than its task names (a whole-tree copy, as in the source above).
   The result shows under *How we know*. *Check again* in the app runs the same check. Reuses `verifyTask`.
3. **The agent fills the task page.** `rigora_task` lets the agent open a task itself (title and the issue keys it works on), not only one sent from Rigora. The server's instructions say the order: read the issues, open a task, fix, `rigora_check`, a draft pull request, `done`. The task page and the spinner work as now, fed by the agent.
4. **Remove the background runs.** Rigora's own Claude runs, the queue, plan first and the second review go, with the buttons that start them: *Send to Claude*, *Let Claude fix this*, *Continue in Claude Code*, *Ask for a change*, *Start* on the AI reviews and the send window. The *Next step* card says what the agent should do next, as a line to copy. Screens to change: Issues, Fix, Checks, Security, Findability, Content, Blog, Git, Hosting, Workflows, AI test. Settings › AI tools keeps the MCP connection and drops model and effort.
5. **Apply fix for packages.** On a leak with a fixed version in the same major version: a window shows the change (`next 16.2.6 → 16.2.9`); on the click Rigora makes a branch from the base, updates the package with the project's package manager, checks that the lockfile has the fixed version, runs step 2 and opens a draft pull request. Anything else (a new major version, a migration, no fixed version) has no button.
6. **Scans on any branch.** A branch picker on Issues and Security. The scanners that need no install (Gitleaks, Semgrep, OSV, the index) run in a clean copy of that branch. Rows say *new on this branch* or *fixed on this branch*, compared with its base.

## Files

- `packages/adapters/src/git.ts`: the remote default branch
- `packages/core`: `base` in the project config
- `packages/mcp`: `index.ts` (instructions, `rigora_check`, `rigora_task`), `verifyTask.ts`, `tasks.ts`; `runTask.ts`, `planTask.ts`, `reviewTask.ts` and most of `taskPrompt.ts` go
- `apps/desktop/sidecar/rpc.ts`: `tasks.add`, `change`, `retry`, `stop`, `plan` and `options` go; `branch.scan` and `packages.fix` are new
- `apps/desktop/src`: the screens in step 4, `Fix.tsx`, `Tasks.tsx`, `SendWindow.tsx` (goes), `Settings`

## MCP

- New: `rigora_check`
- Changed: `rigora_task` (the agent opens a task); `rigora_list_issues` and `rigora_list_security_issues` take a branch
- The server's instructions describe the way of working; tool descriptions stay short

## Done when

- No button in the app starts an AI that changes code.
- A change like the source above ends with *Rigora stopped: compared with the wrong branch*, not with green checks.
- A task an agent starts in its own session shows on the task page with its steps, live.
- *Apply fix* opens a draft pull request from the right base, and only for packages.
- `pnpm guard`, `pnpm typecheck` and `pnpm test` are green, and the docs pages match.

## Out of scope

- A setting that brings the background runs back
- *Apply fix* for findings in code
- Starting or steering the agent from Rigora
- Automatic merging
