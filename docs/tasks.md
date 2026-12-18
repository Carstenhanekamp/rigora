# Claude tasks

*Send to Claude* starts Claude Code in the background (decision 0035). Rigora shows what Claude is doing only from what Claude reports itself (decision 0032); it never reads Claude's private session files.

## How a task moves

1. **Queued**: you click *Send to Claude*, for example on an issue, a security finding or a findability problem, or in the top bar. The button says *Sent* or makes place for the task's state. Rigora adds a task, copies a prompt that starts with `Rigora task <id>`, and starts Claude Code (below). Without Claude Code or Git the task waits: paste the prompt in Claude Code or Codex yourself. *Copy prompt* on other screens makes no task: it only copies a prompt for you to finish or paste (decision 0080).
2. **Running**: the AI tool calls `rigora_task` with `start` and its steps. Each finished step moves the progress bar.
3. **Rigora is checking**: Claude is done and its pull request is a draft. Rigora runs the project's own checks on the branch (below). A tool you started yourself skips this step.
4. **Ready for review**: the checks passed and Rigora marked the PR ready. The PR button opens it. Without a PR the task is *Done*.
5. **Your turn**: something is open, named on the task. The PR stays a draft. *Check again* runs the checks again after you worked on it; *Remove* clears the task and leaves the branch and the PR.
6. **Merged**: on a screen that shows tasks (such as Overview and Issues), Rigora asks GitHub once a minute about their open pull requests. After a merge it runs `git fetch`, so the next task starts from the new main; your own folder does not change. Issues come from your folder, so until you pull the merge in, the task says *not in your folder yet* and its issues show *Merged*. After that Rigora runs the security scanners again, and what is left shows as open; Findability and Domains follow at their own next check. A pull request you close without merging clears the task. Then the task leaves the list by itself, unless it has points under *Before the deploy*: it stays with those until *Remove*. *Remove* also clears a task Rigora cannot follow, for example without `gh`.
7. **Failed**: the tool calls `rigora_task` with `failed` and the reason.

## What Rigora checks

The checks run on the pushed commit, in a clean folder of their own that is removed afterwards. So they never touch the task's folder, and what passes is exactly what is in the pull request (plan 0048, decision 0072). One after another:

1. everything is committed, and GitHub has the same commit (work you pushed from elsewhere is fetched first)
2. installing from the lockfile works
3. the scripts in `package.json` that exist: `lint`, `typecheck` (also `type-check`, `check-types`, `tsc`), `test`, `test:unit` and `build`. No end-to-end tests. Ten minutes per script at most.

A script that fails runs once more on the commit before the task. When it failed there too it shows as *already failed* and does not hold the PR back. That happens for example when the build needs a `.env`: the folder has none, because Rigora does not copy secrets. When the branch gets a new commit during the checks, the task asks to check again. In a monorepo the scripts of the opened project run. A project without any of these scripts always ends as *Your turn*. The output of a failed script is in *Log*.

Closing Rigora cuts the checks off; they start again when you open the project. Without Claude Code this step still works.

### The second review

When the checks are green, a fresh Claude Code reads the change (plan 0049, decision 0073). It knows nothing of the first run, can only read, and gets the task, the text of the pull request and the results of the checks. What it finds blocking shows as what is open, and the pull request stays a draft. When it gives no answer (a limit, not signed in) the task is *Your turn* too. It uses your own Claude plan; turn it off with *Second review* in *Settings > AI tools*.

### Before the deploy

What a person must do before the change goes live, such as a database migration, rights on a folder or a new environment variable. Claude reports it with its pull request, the second review adds what is missing, and it shows under the task.


## Continue in Claude Code

On a task Rigora ran itself, when it is *Your turn* or *Ready for review*. It copies a prompt with the task, what is open and what to do before the deploy, and opens Claude Code in the task's folder with that prompt filled in. Nothing is sent until you press Enter. Where it opens is in *Settings > AI tools*: *Claude app*, *Terminal*, or *Copy only*. The terminal link works after you have used `claude` once in a terminal on this computer. Push to the same branch, then click *Check again*.

## Package updates

Known leaks in packages (OSV-Scanner) are not mixed with code issues. *Update packages* on Issues sends them as one task, and only in that task may Claude look up and change package versions. Its prompt asks to keep packages that belong together on one version, to avoid a new major version, and to say whether a database migration is needed.

## How Rigora starts Claude Code

- With the model and effort from *Settings > AI tools* (Opus and high by default). The first line of *Log* names the model Claude Code used.

- When Claude Code is not signed in, the task waits with *Waiting until you sign in to Claude Code*; after *Sign in* on MCP and AI tools the waiting tasks start.
- One task at a time per project; the next waiting task starts after it. Tasks still waiting when you open a project start then; a run that was cut off by closing Rigora becomes *Failed*, with its work on the branch.
- The branch starts from GitHub's copy of the default branch (`origin/main`) when there is one.
- Claude works in its own Git worktree (in Rigora's cache folder) on branch `rigora/<id>`, made from the default branch. Your own working copy is never touched.
- `claude -p` runs with your own Claude login and only Rigora's MCP server. Allowed without asking: editing files, `git status/diff/log/show/add/commit/restore`, pushing its own branch, `gh pr create`, installing dependencies from the lockfile (and changing versions in a task about packages), and the project's `test`/`run` scripts. Everything else is refused; merging, force-pushing, `gh pr merge`, `gh api` and deploy tools are always refused, also when your project's Claude settings allow them. Only the project's Claude settings are loaded, not your own. Merging stays your click.
- Claude opens the pull request as a draft and may not mark it ready. A repository without draft pull requests (some private ones) gets a normal one; trust the state of the task there. When pushing or the PR was not possible, the branch has the work. When Claude stops without reporting, Rigora looks at the branch itself: with commits on it the task goes on to the checks, without it is *Failed* with Claude's last line.
- *Try again* on a failed task puts it back in the queue; it goes on in the same folder and branch.
- After *Done* or *Ready for review* the worktree folder is removed when nothing is left uncommitted; after *Your turn*, *Failed* or *Stop* it stays, so nothing is lost.

An issue with a task shows *Queued*, *Claude running*, *Rigora is checking*, *Your turn* or *Claude failed* instead of *Send to Claude*, on Issues and under Needs attention on Overview.

*Stop* marks a waiting or running task as stopped and ends the Claude Code that Rigora started. A tool you started yourself learns it at its next `rigora_task` call and stops. A task stays *Queued* until the tool reports, so a tool without Rigora's MCP server never moves it: stop it yourself.

A failed task leaves the list when all its issues went along in a pull request that was merged later. Finished tasks disappear after a week, with their folder when nothing in it is uncommitted; files Git ignores, such as a `.env` you put there, go with it. *Your turn* stays until you clear it. Tasks are kept on this computer only, in the cache folder, not in your repo.

## For AI tools

`rigora_task` (in every profile):

- without `task`: the open tasks, one line each, and which one is next
- with `task` only: its full prompt
- `deploy` with `done`: what a person must do before this goes live
- `start` with `steps` (a few words each), `step` (how many are finished), `done` with `pr` and `branch`, or `failed` with the reason: one line back, or "stopped by the user"
