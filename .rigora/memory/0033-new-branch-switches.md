# 0033 Nieuwe branch creates and switches, locally

Date: 2026-12-14

## Choice
*Nieuwe branch* on the Git screen runs `git switch -c <name> <default branch>` in the project: the branch is made from the default branch and checked out. Uncommitted changes go along. Nothing is pushed. It starts from the local default branch, as `git switch -c` in a terminal would; after *Ophalen* that may still be behind GitHub until the user pulls.

## Options
- Only create the branch (`git branch`): leaves the working copy alone, but then the user still has to switch in a terminal, which is the point of the button.
- Create and push: puts work on GitHub without a click on *push*; against the rule that outward actions need the user's own step.
- Create and switch (chosen): what a developer means by "new branch"; git itself refuses when a switch would overwrite local changes.
