---
status: accepted
date: 2026-12-21
---

# 0105 A new feature is a Claude task that starts with a plan

**Decision.** *New feature* on Workflows asks what it should do and sends it as a task with *Show me the plan first* on. It has the same page, checks and merge as a fix. Only making a branch and an empty plan stays possible in the same window (decision 0052).

**Why.** The button made a branch and an empty file, and then nothing happened. A feature needs the same steps as a fix, and those exist.

**Alternatives.** A run of its own that follows the skills step by step: a second way to do the same thing. Building without a plan: for something new the user wants to steer first.
