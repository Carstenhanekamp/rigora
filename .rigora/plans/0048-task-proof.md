---
status: approved
step: done
branch: feat/task-checks
---

# Plan 0048: a task's pull request stays a draft until Rigora has checked it

Asked for by the user: every PR of *Naar Claude* starts as a draft, Rigora itself runs the checks, and the model and effort are a setting.

## Goal

*Klaar voor review* means proven: Rigora installed and ran the project's own checks on the branch. Otherwise the task says *Jij bent aan zet*, with what is open.

## Data

- `ClaudeTaskState` gets `check` (Rigora checks the branch) and `draft` (the user is next). `ClaudeTask.checks?: { name, ok, before?, place? }[]`.
- `done` from Claude in a run Rigora started (`own`) gives `check`, not `pr` or `done`. `settleTask` writes the end state.
- `packages/mcp/src/verifyTask.ts`, on the pushed commit in a temporary worktree (`<task folder>-check`):
  1. nothing uncommitted, and the commit on GitHub is the one in the folder (with a PR)
  2. install from the lockfile
  3. the scripts in `package.json`: lint, typecheck, unit tests, build; one after another
  4. a script that fails runs once more on the commit before the task. Fails there too: shown as *faalde al*, does not hold the PR back.
- Nothing open and at least one script green: `gh pr ready`, state `pr` (or `done` without a PR). Else `gh pr ready --undo`, state `draft`, `note` with what is open.
- A branch with no commits: `done`, no checks.
- Cut off while checking (app closed): the checks start again when the project opens. *Stoppen* ends the running script.

## Model and effort

- *Instellingen > AI-tools*, card *Naar Claude*: *Model* (Opus, Sonnet, Haiku, Fable; the aliases, so the newest of each) and *Denkkracht* (low to max). Default Opus and high. On this computer (`rigora.settings`); the app tells the sidecar at start and on a change. Only listed values reach the command line.
- The log shows the model Claude Code really used.

## Prompt

Install first; which commands are allowed; `gh pr create --draft` (a normal PR when the repository has no drafts); per issue solved, not solved or left on purpose in the PR text. `gh pr ready` is denied for Claude.

## Screen

*Bij Claude* and *Taken bij Claude*: *Rigora controleert* with the script that runs, *Jij bent aan zet* with what is open. *Bij Claude* has *Opnieuw controleren* and *Weghalen*. Notification: *jij bent aan zet*.

## Done when

Tests cover green, red, red before, dirty, not pushed, no scripts, stop, resume; docs/tasks.md and docs/screens/settings.md are updated; CI is green.

## Out of scope (plan 0049)

A second Claude that reviews, package updates as a task, *Voor de deploy*, and *Verder in Claude Code*.
