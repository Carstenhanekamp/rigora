---
status: approved
step: check
branch: feat/claude-runs-tasks
---

# Plan 0033: Naar Claude starts Claude Code

Approved by the maintainer ("Optie 1: zelf starten"). Replaces the "the user starts Claude" part of decision 0032 (see 0035).

## Goal

A task sent with *Naar Claude* is picked up without the user opening Claude Code: Rigora starts `claude -p` in the background and the task ends in a pull request.

## Steps

1. Runner (`packages/mcp/src/runTask.ts`):
   - Starts only when `claude` is installed and the project is a Git repository; otherwise the task stays *In wachtrij* and the copied prompt still works by hand.
   - A Git worktree per task in the cache folder, branch `rigora/<task id>` from the default branch. The user's own working copy is never touched.
   - `claude -p` in that worktree with only Rigora's MCP server (`--mcp-config`, `--strict-mcp-config`) pointing at the project, so `rigora_task` reports to the same task.
   - Permissions (`--permission-mode acceptEdits`, `--allowedTools`): edit files, read-only git, `git add`/`commit`, `git push` of its own branch only, `gh pr create`, installing dependencies from the lockfile, and the project's own `test`/`run`/`typecheck` scripts. Everything else is refused, because nobody is there to answer.
   - One run per project at a time; the next waiting task starts after it.
   - When Claude exits without reporting done or failed, the task becomes *Mislukt* with the last line of its output.
   - After *Klaar voor review* or *Klaar* the worktree folder is removed (the branch stays); after a failure it stays, so no work is lost.
2. Sidecar: `tasks.add` starts the runner; `tasks.stop` also ends the process; opening a project picks up tasks still waiting.
3. Screen: unchanged, apart from the waiting line: *wacht op Claude Code*.
4. Tests: the arguments (permissions, MCP config, branch), the queue per project, a run that exits without a report. Real run with `claude -p` on a scratch repository. Docs: `docs/screens/overview.md` or the tasks docs page.

## MCP

No new tool. `rigora_task` is how the started Claude reports, as before.

## Done when

*Naar Claude* on a scratch project ends in a commit on `rigora/<id>` and the task shows *Klaar* or *Klaar voor review* without opening Claude Code.

## Out of scope

Codex and Cursor (they have no runner yet), choosing permissions per project, a run that survives quitting the app (a task left running then stays *Bezig* until stopped).
