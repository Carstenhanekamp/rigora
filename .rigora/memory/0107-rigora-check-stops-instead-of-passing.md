---
status: accepted
date: 2026-12-22
---

# 0107 rigora_check stops instead of passing

**Decision.** `rigora_check` judges an agent's work only when it can be judged fairly: on a branch of its own, everything committed, the same commit as its pull request, a branch that started from its base, and a size a task can have (300 files at most, unless the user asked for more). Otherwise it stops, says why, and runs nothing. A commit whose files are exactly those of a commit on the base, while its parent's are not, counts as a copy of the base.

**Why.** The source of plan 0070: a branch that started from an old base copied the files of the right one in one commit. The pull request showed 892 changed files for a change of 3, and the checks passed, because they ran against the old base. A green check there is worse than none.

**Alternatives.** Run the checks anyway and only warn: the warning gets lost next to green checks. Compare the size with the issues of the task: tasks without issues (a feature) have nothing to compare with.
