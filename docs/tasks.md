# Claude tasks

*Send to Claude* starts Claude Code in the background (decision 0035). Rigora shows what Claude is doing only from what Claude reports itself (decision 0032); it never reads Claude's private session files.

## How a task moves

1. **Queued**: you click *Send to Claude*, for example on an issue, a security finding or a findability problem, or in the top bar. For two or more issues a window opens first (below). Rigora adds a task and starts Claude Code. Without Claude Code or Git the task waits; Codex, or Claude Code when you start it yourself, finds it with `rigora_task`. *Copy prompt* on other screens makes no task: it only copies a prompt for you to finish or paste (decision 0080).
2. **Running**: the AI tool calls `rigora_task` with `start` and its steps. Each finished step moves the progress bar.
3. **Rigora is checking**: Claude is done and its pull request is a draft. Rigora runs the project's own checks on the branch (below). A tool you started yourself skips this step.
4. **Ready for review**: the checks passed and Rigora marked the PR ready. The PR button opens it. Without a PR the task is *Done*.
5. **Your turn**: something is open, named on the task. The PR stays a draft. The task's page starts with *Next step*: one button for what helps now, such as *Let Claude fix this*, *Check again* or *Merge…*. *Check again* runs the checks again after you worked on it; *Remove* clears the task and leaves the branch and the PR.
6. **Merged**: you clicked *Merge*, or merged on GitHub. On a screen that shows tasks, Rigora asks GitHub once a minute about their open pull requests. After a merge it runs `git fetch`, so the next task starts from the new main, and looks for the problem again on a copy of what was merged. Issues come from your folder, so until the merge is in it, the task says *not in your folder yet* and its issues show *Merged*; *Update folder* brings it in. After that Rigora runs the security scanners you use again, and what is left shows as open; Findability and Domains follow at their own next check. The task then moves to the *Merged* tab of Issues, unless it has points under *Before the deploy*: those stay in view until *Remove*. A pull request you close without merging clears the task. *Remove* also clears a task Rigora cannot follow, for example without `gh`.
7. **Failed**: the tool calls `rigora_task` with `failed` and the reason.

Every state has one next step as a button on the task, and a click on the task opens its page.

## Before you send

For two or more issues a window shows what goes along: at most 20 at once, the errors ticked. You can untick, write what Claude must leave alone, and choose *Show me the plan first*. One issue goes straight away; its opened row has the same two choices (decision 0102).

*Show me the plan first* (decision 0103): Claude only reads, and writes a plan: what changes, what stays the same, the files, what you must do, and at most three questions, with its advice first. The task then says *Plan ready*. *Build this* starts the work with exactly that plan, *Change the plan* asks for another one, *Stop* ends it. This costs a second run on your Claude plan.

## The page of a fix

A click on a task opens it, from Issues, Overview, Security, the menu bar or search:

- **The strip**: planned, built, checked, merged, live. *Live* is filled only when your host told GitHub that the merged version is on the production site; otherwise Rigora does not know.
- **What changed**: in plain words from Claude, or the code per file. The code is cut when it is long.
- **How we know it works**: whether the problem is still found when Rigora looks again the same way it was found, then the project's own checks and the second review. A live site, a domain, a build or the Git history cannot be checked on a branch, so for those it says that it is checked after the merge. The same goes for a problem that is only in files you did not push: the branch never had it, so Rigora does not call it solved.
- **Ask for a change**: one sentence; Claude goes on in the same pull request and everything is checked again. Stopping that, also while Rigora checks, leaves the pull request as it was, to be checked again. When somebody merged the pull request before Claude started, the task goes to *Merged* and says that you can send the change as a new task. When the pull request is merged before the change is in it, the task stays with you and says that the newest work is still on its branch.
- **Remember for next time**: adds a short rule about this kind of problem to `AGENTS.md` in your folder, after a click.
- **Merge** (decision 0099): opens a window that says what goes in, what happens at your host, and what to do first. Rigora merges with the method your repository uses, and only the commit it checked. It stops, and says why, when the pull request has newer commits, a check on GitHub failed or still runs, there is a conflict, or you have not ticked the points of *Before the deploy*. With a merge queue GitHub merges a little later. Claude and the MCP tools can never merge.
- **What is left**: after the merge, the open steps: update your folder, what you do yourself, and whether it is live.

*Update folder* (decision 0100) only adds the commits from GitHub to your default branch. Your own changes stay as they are. When you are on another branch, have commits that are not on GitHub, or the update touches a file you changed or made yourself (also one that Git ignores, such as `.env.local`), it changes nothing and says which.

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

On a task Rigora ran itself, when it is *Your turn* or *Ready for review*. It makes a prompt with the task, why the last run failed, what is open and what to do before the deploy, and opens Claude Code in the task's folder with that prompt filled in. Nothing is sent until you press Enter. Where it opens is in *Settings > AI tools*: *Claude app*, *Terminal*, or *Copy only*. The terminal link works after you have used `claude` once in a terminal on this computer. Push to the same branch, then click *Check again*.

## Package updates

Known leaks in packages (OSV-Scanner) are not mixed with code issues. *Update packages* on Issues sends them as one task, and only in that task may Claude look up and change package versions. Its prompt asks to keep packages that belong together on one version, to avoid a new major version, and to say whether a database migration is needed.

## How Rigora starts Claude Code

- With the model and effort from *Settings > AI tools* (Opus and high by default). The first line of *Log* names the model Claude Code used.

- When Claude Code is not signed in, the task waits with *Waiting until you sign in to Claude Code*; after *Sign in* on MCP and AI tools the waiting tasks start.
- One task at a time per project; the next waiting task starts after it. Tasks still waiting when you open a project start then; a run that was cut off by closing Rigora becomes *Failed*, with its work on the branch.
- The branch starts from GitHub's copy of the default branch (`origin/main`) when there is one. Which branch is the default is described on the [Git page](screens/git.md).
- Claude works in its own Git worktree (in Rigora's cache folder) on branch `rigora/<id>`, made from the default branch. Your own working copy is never touched.
- `claude -p` runs with your own Claude login and only Rigora's MCP server. Allowed without asking: editing files, `git status/diff/log/show/add/commit/restore`, pushing its own branch, `gh pr create`, installing dependencies from the lockfile (and changing versions in a task about packages), and the project's `test`/`run` scripts. Everything else is refused; for Claude, merging, force-pushing, `gh pr merge`, `gh api` and deploy tools are always refused, also when your project's Claude settings allow them. Only the project's Claude settings are loaded, not your own. Merging stays your click.
- Claude opens the pull request as a draft and may not mark it ready. A repository without draft pull requests (some private ones) gets a normal one; trust the state of the task there. When pushing or the PR was not possible, the branch has the work. When Claude stops without reporting, Rigora looks at the branch itself: with commits on it the task goes on to the checks, without it is *Failed* with Claude's last line.
- *Try again* on a failed task puts it back in the queue; it goes on in the same folder and branch, and Claude is told why the last run failed.
- After *Done* or *Ready for review* the worktree folder is removed when nothing is left uncommitted; after *Your turn*, *Failed* or *Stop* it stays, so nothing is lost.

An issue with a task shows *Queued*, *Claude running*, *Rigora is checking*, *Plan ready*, *Your turn*, *Ready for review* or *Claude failed* instead of *Send to Claude*, on Issues and under Needs attention on Overview.

*Stop* marks a waiting or running task as stopped and ends the Claude Code that Rigora started. A tool you started yourself learns it at its next `rigora_task` call and stops. A task stays *Queued* until the tool reports, so a tool without Rigora's MCP server never moves it: stop it yourself.

A failed task leaves the list when all its issues went along in a pull request that was merged later. Finished tasks leave this computer after a week and merged ones after 90 days; one that waits for you never does. The folder of a finished task goes too when nothing in it is uncommitted; files Git ignores, such as a `.env` you put there, go with it. *Your turn* stays until you clear it. Tasks are kept on this computer only, in the cache folder, not in your repo.

## For AI tools

`rigora_task` (in every profile):

- `open` with a short title, `issues` and `steps`: the agent opens a task of its own for what you asked (plan 0070). It runs at once and shows on Tasks; only real issue keys are kept
- without `task`: the open tasks, one line each, and which one is next
- with `task` only: its full prompt
- `changed` with `done`: what changed, in plain words, for the page of the fix
- `deploy` with `done`: what a person must do before this goes live
- `start` with `steps` (a few words each), `step` (how many are finished), `done` with `pr` and `branch`, or `failed` with the reason: one line back, or "stopped by the user"

`rigora_check` (Build and Ship, plan 0070): the agent calls it before it says it is done. Rigora runs the checks above on the agent's last commit, in a clean copy in Rigora's cache folder, compared with the branch its pull request goes into, or the [default branch](screens/git.md) without one. With `issues`, or a `task`, it also looks for those problems again. With `task` the result shows on the task: *Your turn* with what is open, or ready. It works from a worktree of the project too.

It stops, and checks nothing, when:

- GitHub does not answer the question whether the branch has a pull request (a login problem or offline): the base is then unknown
- the folder is not on a branch, or is on the base branch itself
- something is not committed
- the pull request on GitHub has another commit than the folder
- a commit copies all files of the base instead of starting from it (decision 0107)
- the change touches more than 300 files compared with the base, unless `large` says the user wants that

A running task stays running after a check, so the agent can still report steps; `done` while the check found something open makes it *Your turn*, and the page of the fix then gives a line to give the agent. Only a commit that passed is recorded as checked, so only that one can be merged. Rigora's own runs keep their own check and second review: `rigora_check` does not change them. A task opened in a worktree belongs to the project's main folder, for both tools. The scripts come from the agent's commit, so a changed `test` script passes too; the second review is what reads that.

### The agent's workflow

Rigora's MCP server tells every client how to work with it, in its instructions, so no skill needs installing (plan 0070): look at what Rigora found, open a task, work on a new branch from the base, `rigora_check` until it says ready, open a draft pull request into the branch it compared with, then `done`. It never merges or deploys: you do that in Rigora.
