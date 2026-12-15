# Taken bij Claude

*Naar Claude* starts Claude Code in the background (decision 0035). Rigora shows what Claude is doing only from what Claude reports itself (decision 0032); it never reads Claude's private session files.

## How a task moves

1. **In wachtrij**: you click *Naar Claude* on an issue (Issues) or in the top bar (Overzicht, Issues). Rigora adds a task, copies a prompt that starts with `Rigora-taak <id>`, and starts Claude Code (below). Without Claude Code or Git the task waits: paste the prompt in Claude Code or Codex yourself.
2. **Bezig**: the AI tool calls `rigora_task` with `start` and its steps. Each finished step moves the progress bar.
3. **Rigora controleert**: Claude is done and its pull request is a draft. Rigora runs the project's own checks on the branch (below). A tool you started yourself skips this step.
4. **Klaar voor review**: the checks passed and Rigora marked the PR ready. The PR button opens it. Without a PR the task is *Klaar*.
5. **Jij bent aan zet**: something is open, named on the task. The PR stays a draft. *Opnieuw controleren* runs the checks again after you worked on it; *Weghalen* clears the task and leaves the branch and the PR.
6. **Mislukt**: the tool calls `rigora_task` with `failed` and the reason.

## What Rigora checks

The checks run on the pushed commit, in a clean folder of their own that is removed afterwards. So they never touch the task's folder, and what passes is exactly what is in the pull request (plan 0048, decision 0072). One after another:

1. everything is committed, and GitHub has the same commit (work you pushed from elsewhere is fetched first)
2. installing from the lockfile works
3. the scripts in `package.json` that exist: `lint`, `typecheck` (also `type-check`, `check-types`, `tsc`), `test`, `test:unit` and `build`. No end-to-end tests. Ten minutes per script at most.

A script that fails runs once more on the commit before the task. When it failed there too it shows as *faalde al* and does not hold the PR back. That happens for example when the build needs a `.env`: the folder has none, because Rigora does not copy secrets. When the branch gets a new commit during the checks, the task asks to check again. In a monorepo the scripts of the opened project run. A project without any of these scripts always ends as *Jij bent aan zet*. The output of a failed script is in *Log*.

Closing Rigora cuts the checks off; they start again when you open the project. Without Claude Code this step still works.

## How Rigora starts Claude Code

- With the model and effort from *Instellingen > AI-tools* (Opus and high by default). The first line of *Log* names the model Claude Code used.

- When Claude Code is not signed in, the task waits with *Wacht tot je inlogt bij Claude Code*; after *Inloggen* on MCP en AI-tools the waiting tasks start.
- One task at a time per project; the next waiting task starts after it. Tasks still waiting when you open a project start then; a run that was cut off by closing Rigora becomes *Mislukt*, with its work on the branch.
- The branch starts from GitHub's copy of the default branch (`origin/main`) when there is one.
- Claude works in its own Git worktree (in Rigora's cache folder) on branch `rigora/<id>`, made from the default branch. Your own working copy is never touched.
- `claude -p` runs with your own Claude login and only Rigora's MCP server. Allowed without asking: editing files, `git status/diff/log/show/add/commit/restore`, pushing its own branch, `gh pr create`, installing dependencies from the lockfile, and the project's `test`/`run` scripts. Everything else is refused; merging, force-pushing, `gh pr merge`, `gh api` and deploy tools are always refused, also when your project's Claude settings allow them. Only the project's Claude settings are loaded, not your own. Merging stays your click.
- Claude opens the pull request as a draft and may not mark it ready. A repository without draft pull requests (some private ones) gets a normal one; trust the state of the task there. When pushing or the PR was not possible, the branch has the work. When Claude stops without reporting, Rigora looks at the branch itself: with commits on it the task goes on to the checks, without it is *Mislukt* with Claude's last line.
- *Opnieuw* on a failed task puts it back in the queue; it goes on in the same folder and branch.
- After *Klaar* or *Klaar voor review* the worktree folder is removed when nothing is left uncommitted; after *Jij bent aan zet*, *Mislukt* or *Stoppen* it stays, so nothing is lost.

An issue with a task shows *In wachtrij*, *Claude bezig*, *Rigora controleert*, *Jij bent aan zet* or *Claude mislukt* instead of *Naar Claude*, on Issues and under Aandacht nodig on Overzicht.

*Stoppen* marks a waiting or running task as stopped and ends the Claude Code that Rigora started. A tool you started yourself learns it at its next `rigora_task` call and stops. A task stays *In wachtrij* until the tool reports, so a tool without Rigora's MCP server never moves it: stop it yourself.

Finished tasks disappear after a week, with their folder when nothing in it is uncommitted; files Git ignores, such as a `.env` you put there, go with it. *Jij bent aan zet* stays until you clear it. Tasks are kept on this computer only, in the cache folder, not in your repo.

## For AI tools

`rigora_task` (in every profile):

- without `task`: the open tasks, one line each, and which one is next
- with `task` only: its full prompt
- `start` with `steps` (a few words each), `step` (how many are finished), `done` with `pr` and `branch`, or `failed` with the reason: one line back, or "stopped by the user"
