# 0072 Rigora proves a task's pull request; Claude does not mark it ready

A real run ended with a ready PR while typecheck, lint and tests had not run: Claude said so in the text, but the state said *Klaar voor review*.

Decision: Claude opens a draft and reports done. Rigora then installs and runs the project's own lint, typecheck, unit test and build scripts on the pushed commit, in a clean temporary worktree, and only Rigora marks the PR ready. End-to-end tests are left out: they need browsers and a running site.

A script that fails is run once on the commit before the task. The worktree has no `.env` (secrets stay out of it), so a build can fail there for a reason that is not the change. When it failed before too, it is shown as *faalde al* and does not hold the PR back; otherwise every task in such a project would stay a draft and the state would say nothing.

Not chosen: running the checks in the task's own folder. It saves one install, but a build writes files there, work the user does meanwhile could be lost, and uncommitted files could make a check pass that fails on GitHub.

Not chosen: giving the checks the user's `.env`. Tests and builds could then write to the user's development database.

This runs project scripts without a separate click (plan 0012 asked for one). *Naar Claude* is that click: Claude already runs the same scripts in the same folder (decision 0035).

Limit: a task that has to repair a check that was already red can end as *Klaar voor review* with that check *faalde al*. The second review (plan 0049) looks at that.
