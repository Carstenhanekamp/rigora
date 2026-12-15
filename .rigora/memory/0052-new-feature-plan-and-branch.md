# 0052 Nieuwe feature makes the branch, then the plan

Date: 2026-12-15

## Choice
*Nieuwe feature* on Werkwijzen asks for a name only. It makes `feature/<name>` with `createBranch` (the same as *Nieuwe branch* on Git, so it switches to it, decision 0033), from `origin/<default>` when that exists (the local default branch is often behind after a merge on GitHub), without an upstream. Then it writes the plan with `branch:` set, through the same code as *Nieuw* in Geheugen. The branch comes first: when the name is taken, nothing is written. Nothing is committed or pushed.

It refuses when the working tree has changes. *Nieuwe branch* takes them along, but here the change is often the last feature's uncommitted plan, which would end up on the wrong branch. The feature then shows in *Ontwerpen*, waiting for approval.

## Options
- Only write the plan, branch later: the Bouwen step expects its own branch, and the board shows the branch from the start.
- Ask for the branch name and start branch: more fields for a choice almost nobody changes; *Nieuwe branch* on Git is there for that.
- Start Claude Code on the design step: a task needs the user's click on *Naar Claude* (decision 0035); a new feature only prepares the work.
