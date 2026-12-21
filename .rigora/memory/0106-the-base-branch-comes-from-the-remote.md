---
status: accepted
date: 2026-12-22
---

# 0106 The base branch comes from the remote

**Decision.** The branch work starts from, and is compared with, is `base` in `.rigora/config.json` when that branch exists. Without it, Rigora asks the remote which branch is its default (`git ls-remote --symref origin HEAD`, at most every 10 minutes). Only when neither answers does the local `origin/HEAD`, then `main` or `master`, count.

**Why.** Git sets the local `origin/HEAD` once, at clone time. When the default on GitHub changed later, Rigora started work from an old branch and checked it against that same old branch, so a wrong pull request still looked fine (plan 0070).

**Alternatives.** `git remote set-head origin --auto`: fixes it too, but writes in the user's repository. `gh repo view`: needs a GitHub login, and works only for GitHub. Asking the user on every project: one more step for something Git can answer.
