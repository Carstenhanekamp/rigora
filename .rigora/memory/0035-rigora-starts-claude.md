# 0035 Naar Claude starts Claude Code in the background

Date: 2026-12-15

## Choice
The maintainer chose that *Naar Claude* starts Claude Code itself (`claude -p`) instead of waiting until the user asks Claude in a session. This replaces "the user stays in charge of when Claude runs" in decision 0032; reporting through `rigora_task` stays.

## Guard rails
- The click on *Naar Claude* is the consent for that one task.
- Claude works in its own Git worktree on branch `rigora/<id>`, never in the user's working copy.
- A fixed list of allowed tools (edit files, git on its own branch, `gh pr create`, the project's install and test scripts). Nothing else runs, since no one can answer a question (`--permission-prompts none`).
- Only the project's own Claude settings are loaded (`--setting-sources project`), and a deny list (merge, force-push, reset, `gh pr merge`, `gh api`, deploy CLIs, curl) wins over any allow rule there.
- The allow list guards against mistakes, not a hostile prompt: Claude can edit a script and run it through `npm run`. Issue text can contain words from outside (an advisory summary), so this is a real if small risk the user accepts with the click.
- It ends in a pull request; merging stays a click of the user (AGENTS.md section 9).

## Options
- Session hook (Claude picks tasks up when the user opens Claude Code): safer, but nothing happens until the user opens a session.
- Start Claude from the app (chosen): what *Naar Claude* promises; it uses the user's own Claude login and usage.
