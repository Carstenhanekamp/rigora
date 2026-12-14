# Taken bij Claude

Rigora shows what Claude Code (or Codex) is doing for your project, but only what the AI tool reports itself (decision 0032). Rigora never starts or stops the tool and never reads its private session files.

## How a task moves

1. **In wachtrij**: you click *Naar Claude* on an issue (Issues) or in the top bar (Overzicht, Issues). Rigora adds a task and copies a prompt that starts with `Rigora-taak <id>`. Paste it in Claude Code or Codex.
2. **Bezig**: the AI tool calls `rigora_task` with `start` and its steps. Each finished step moves the progress bar.
3. **Klaar voor review**: the tool calls `rigora_task` with `done` and the PR. The PR button opens it. Without a PR the task is *Klaar*.
4. **Mislukt**: the tool calls `rigora_task` with `failed` and the reason.

*Stoppen* marks a waiting or running task as stopped. The AI tool learns this at its next `rigora_task` call and stops. A task stays *In wachtrij* until the tool reports, so a tool without Rigora's MCP server never moves it: stop it yourself.

Finished tasks disappear after a week. Tasks are kept on this computer only, in the cache folder, not in your repo.

## For AI tools

`rigora_task` (in every profile):

- without `task`: the open tasks, one line each, and which one is next
- with `task` only: its full prompt
- `start` with `steps` (a few words each), `step` (how many are finished), `done` with `pr` and `branch`, or `failed` with the reason: one line back, or "stopped by the user"
