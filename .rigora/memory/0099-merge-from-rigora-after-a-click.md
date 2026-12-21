---
status: accepted
date: 2026-12-21
---

# 0099 Merge from Rigora, after a click

**Decision.** The Fix page has *Merge…*. It opens a window that shows the pull request, the checks, what to do before the merge and what happens next. The merge runs only on the click in that window, and only for the commit Rigora checked (`gh pr merge --match-head-commit`). When GitHub has another commit, nothing is merged and Rigora asks to check again.

**Why.** Merging was the one step for which the user had to leave Rigora, and GitHub does not show what Rigora checked. The rule that merging needs a click stays.

**Alternatives.** A link to GitHub only: the user loses the checks and the points before the deploy. Merging by itself when everything is green: never, that is the user's decision. `gh pr merge` for Claude stays refused.
