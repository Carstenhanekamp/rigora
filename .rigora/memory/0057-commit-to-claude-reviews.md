# 0057 Naar Claude on a commit asks for a review

Date: 2026-12-15

## Choice
*Naar Claude* on the selected commit adds a task that asks Claude to review that commit for bugs: read it with `git show <hash>`, fix real bugs the usual way (own branch, checks), and otherwise close the task saying what was checked. The task is tied to the commit with the key `git:commit:<hash>`, so the button turns into the task chip while Claude has it. *Bekijk diff* shows the diff in the app, read-only and cut at 1500 lines, rather than opening GitHub: it works for commits that are not pushed and without `gh`.

## Options
- Ask the user what Claude should do first: a dialog for every commit, while the board has a single button.
- Explain the commit: the screen already shows the message as *Uitleg*.
- Review for bugs (chosen): the useful default for vibe-coded work, and harmless when there is nothing to fix.
