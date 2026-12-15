# Taken bij Claude

*Naar Claude* starts Claude Code in the background (decision 0035). Rigora shows what Claude is doing only from what Claude reports itself (decision 0032); it never reads Claude's private session files.

## How a task moves

1. **In wachtrij**: you click *Naar Claude* on an issue (Issues) or in the top bar (Overzicht, Issues). Rigora adds a task, copies a prompt that starts with `Rigora-taak <id>`, and starts Claude Code (below). Without Claude Code or Git the task waits: paste the prompt in Claude Code or Codex yourself.
2. **Bezig**: the AI tool calls `rigora_task` with `start` and its steps. Each finished step moves the progress bar.
3. **Klaar voor review**: the tool calls `rigora_task` with `done` and the PR. The PR button opens it. Without a PR the task is *Klaar*.
4. **Mislukt**: the tool calls `rigora_task` with `failed` and the reason.

## How Rigora starts Claude Code

- When Claude Code is not signed in, the task waits with *Wacht tot je inlogt bij Claude Code*; after *Inloggen* on MCP en AI-tools the waiting tasks start.
- One task at a time per project; the next waiting task starts after it. Tasks still waiting when you open a project start then; a run that was cut off by closing Rigora becomes *Mislukt*, with its work on the branch.
- The branch starts from GitHub's copy of the default branch (`origin/main`) when there is one.
- Claude works in its own Git worktree (in Rigora's cache folder) on branch `rigora/<id>`, made from the default branch. Your own working copy is never touched.
- `claude -p` runs with your own Claude login and only Rigora's MCP server. Allowed without asking: editing files, `git status/diff/log/show/add/commit`, pushing its own branch, `gh pr create`, installing dependencies from the lockfile, and the project's `test`/`run` scripts. Everything else is refused; merging, force-pushing, `gh pr merge`, `gh api` and deploy tools are always refused, also when your project's Claude settings allow them. Only the project's Claude settings are loaded, not your own. Merging stays your click.
- It ends with a pull request (*Klaar voor review*), or *Klaar* when pushing or the PR was not possible; the branch then has the work. When Claude stops without reporting, the task is *Mislukt* with Claude's last line.
- *Opnieuw* on a failed task puts it back in the queue; it goes on in the same folder and branch.
- After *Klaar* the worktree folder is removed when nothing is left uncommitted; after *Mislukt* or *Stoppen* it stays, so nothing is lost.

An issue with a task shows *In wachtrij*, *Claude bezig* or *Claude mislukt* instead of *Naar Claude*, on Issues and under Aandacht nodig on Overzicht.

*Stoppen* marks a waiting or running task as stopped and ends the Claude Code that Rigora started. A tool you started yourself learns it at its next `rigora_task` call and stops. A task stays *In wachtrij* until the tool reports, so a tool without Rigora's MCP server never moves it: stop it yourself.

Finished tasks disappear after a week. Tasks are kept on this computer only, in the cache folder, not in your repo.

## For AI tools

`rigora_task` (in every profile):

- without `task`: the open tasks, one line each, and which one is next
- with `task` only: its full prompt
- `start` with `steps` (a few words each), `step` (how many are finished), `done` with `pr` and `branch`, or `failed` with the reason: one line back, or "stopped by the user"
