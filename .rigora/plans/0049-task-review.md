---
status: approved
step: done
branch: feat/task-review
---

# Plan 0049: a second Claude reviews, package updates, before the deploy, and going on in Claude Code

Second half of what the user asked for after the first real pull request (the first half is plan 0048).

## 1. Second review

After Rigora's checks are green, a fresh `claude -p` reads the branch: same model and effort, no memory of the first run, read only (`--tools Read,Grep,Glob,Bash` without any allow rule for Bash, so only commands Claude Code counts as reading; no MCP, no edits). It gets the task, the check results and the base commit, and answers through `--json-schema`: `{ blocking: string[], deploy: string[] }`.

- blocking empty: PR ready. Else *Jij bent aan zet* with the points.
- No answer (limit, signed out): *Jij bent aan zet*, with *de tweede review lukte niet*. Never ready without it while the switch is on.
- *Instellingen > AI-tools*: *Tweede review* (on by default). It costs a second Claude run per task.
- Not when a check is red: the user has to act anyway.

## 2. Package updates

Findings of OSV-Scanner (`scanner:osv:`) go in a task of their own: *Pakketten bijwerken* on Issues. Only when all issues of a task are package findings may Claude also update packages (`npm view/outdated/audit/explain/update/install`, and the same for pnpm, yarn and bun). The prompt: packages of one family on the same version, no major version unless the fix needs it, and say whether a migration is needed. *Fouten naar Claude* no longer mixes them with code issues.

## 3. Voor de deploy

`rigora_task` gets `deploy`: what a person must do before this goes live (a migration, file rights, a new environment variable). At most 8 lines. Kept on the task, shown under it, and the second review adds what was missed.

## 4. Verder in Claude Code

On a draft (primary button) and a ready PR: copies a prompt (task, PR, what is open, before the deploy) and opens Claude Code in the task's folder. *Instellingen > AI-tools*: *Verder in* Claude-app (`claude://code/new?folder=…&q=…`), Terminal (`claude-cli://open?cwd=…&q=…`) or Alleen kopiëren. Both links fill in the prompt and send nothing. Rust command `open_claude` accepts only these two.

## Out of scope

Sending the review back to the first Claude automatically (a loop without a person), the review as a comment on GitHub.
