---
status: accepted
date: 2026-12-21
---

# 0104 Rigora opens a missing pull request

**Decision.** When Claude's work is committed but has no pull request, Rigora's own check pushes the task's branch and opens a draft, before it runs the checks. Only for a project with an `origin` that GitHub answers for, never with force, and only the branch `rigora/<task>`.

**Why.** Sending a task already includes a pull request. When Claude could not push, for example because the GitHub account had no access, the work stayed on a branch in a hidden folder. After the user fixed the access, *Check again* found the same nothing.

**Alternatives.** A separate button *Open pull request*: one more step that always has the same answer. Asking Claude to push again: a paid run for two commands.

Merging stays a click of the user (decision 0099).
