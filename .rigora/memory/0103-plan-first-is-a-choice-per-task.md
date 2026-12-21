---
status: accepted
date: 2026-12-21
---

# 0103 Plan first is a choice per task

**Decision.** *Show me the plan first* starts Claude with tools that only read files, without a shell. It writes what will change, what stays the same, which files and what the user must do, with at most three choices, and stops. Only *Build this* starts the work.

**Why.** For a bigger change the user wants to steer before the work, not after it. A run that can only read cannot start building by accident.

Until the user clicks *Build this*, another AI tool cannot take the task either.

**Alternatives.** Always a plan: slow for small fixes. Claude Code's own plan mode: it needs a terminal to approve.
