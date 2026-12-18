# Git and environments

Which branches exist, what happened on each one (the last two weeks by default), who made each commit, and whether CI passed, in one place.

## The screen

- **Top bar**: the remote, whether the default branch is protected, and why GitHub data is missing when it is. *Fetch* runs `git fetch --prune` and reads everything again. *New branch* asks for a name and runs `git switch -c <name> <default branch>`: the branch starts from the default branch and you are on it at once. Uncommitted changes go along; git refuses when they would be overwritten. Nothing is pushed.
- **Environments**: *Production* is the default branch with its newest version. *Staging* shows when a `staging` branch exists, with how far it is ahead. When Hosting knows the environment, the card shows its host and the state of the last deploy instead of CI; *Previews* shows when the project has preview deploys.
- **Branch graph**: one lane per branch with commits in the chosen period (*14 days*, *3 months* or *All*, which stops at the newest 2000 commits), oldest left, opened at the newest. A branch without commits of its own in that period whose work is already on the default branch still gets a row, marked *merged* or *same as main*. Rows that come from GitHub say *only on GitHub* or *GitHub version*. Your commits are filled, commits by Claude Code are rings, and the newest commit of a branch has a ring in its CI colour. A merged branch keeps its own lane and curves back into the default branch. The newest commit of the default branch is labelled *Production*, of `staging` *Staging*, and of a branch with a pull request *PR #n*. The eye next to a branch hides its lane; hidden lanes are listed under the graph (click one to show it again, or *Show all*). This is kept per project on this computer; the default branch and `staging` cannot be hidden. Hover a commit for a summary, click it for the details below the graph: the message, the body as *Explanation* (without co-author lines), and the changed files with lines added and removed. *View diff* opens what `git show` prints for that commit under it: the changed files and the patch against its first parent, read-only, cut at 1500 lines (and 500 characters a line) with a note saying how much is left out. *Send to Claude* adds a task that asks Claude to review that commit for bugs and fix real ones the usual way; while Claude has it, the button shows the task's state.
- **Branches**: every branch (at most 30) with its last commit, CI, pull request and preview, and the same *merged* and GitHub marks. *Preview* says *production* for the default branch and *staging* for `staging`; another branch gets *view*, which opens its newest preview deployment in the browser, or a dash when it has none.
- **Build failed**: when CI failed on a branch, a card under Branches shows the error lines of the newest failure (the same log view as on Issues, with *Full log*). *Send to Claude* sends the same task as that branch's CI issue on Issues, so either screen shows that Claude has it.

The sidebar shows the number of branches whose CI failed.

## What Rigora reads

| What | How |
|---|---|
| Branches and commits | The local repository with `git`, including the branches `origin` has (as of the last *Fetch*): a branch only on GitHub is added, and a local branch that is behind its GitHub copy shows that copy. The default branch is the remote's `HEAD`, else `main` or `master`. It is compared with `origin/<default>` when that exists, so a merge on GitHub shows before you pull; commits you have not pushed yet stay on it. Git never waits for a password prompt: a fetch that needs one fails. |
| Lanes | Each branch takes its own first-parent chain until it meets a commit already on a lane or the head of another branch: the default branch first, then `staging`, then the longest chains (the older branch on a tie). Commits are placed by committer date, so a rebased commit sits after its parent. |
| Who | *Claude Code* when the message has a `Co-Authored-By: Claude` trailer or the Claude Code footer; *You* when the author email is your `user.email`; otherwise the author's name. |
| Pull requests and CI | The GitHub CLI (`gh pr list`, `gh run list`, `gh api`) with your own `gh` login. CI of a branch with a pull request comes from its checks, the latest run of each; the default branch and `staging` use their latest workflow run. GitHub answers are kept for a minute. |
| Previews | The newest 50 GitHub deployments, in one `gh api graphql` call (kept for a minute too). Vercel, Netlify and most hosts post one per deploy with its address. A branch gets the newest successful (or since replaced) non-production deployment of its head or of a commit on its lane, or one made for the branch by name; only `https` addresses. Hosts that only comment on the pull request, such as Coolify, show no link. |

Without `gh`, without a GitHub remote, or when you are not signed in to `gh`, the screen shows local Git only and says why in the top bar. Rigora never pushes or merges here; it changes branch only when you click *New branch*.

Not shown yet: previews from hosts that post no GitHub deployment, and more than one *Build failed* card (Issues lists every failed branch).

## For AI tools

`rigora_git` gives the same view in a few lines: the remote, the default branch, counts of branches, open pull requests and failing CI, then one line per branch with its last commit, who made it, CI, pull request and preview address. With `branch`, it gives that branch's pull request, its preview and its last 20 commits. With `branch` and `ci_log: true`, it gives the error lines of that branch's latest failed CI run and a link to it.
