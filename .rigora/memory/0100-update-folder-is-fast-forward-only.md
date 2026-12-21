---
status: accepted
date: 2026-12-21
---

# 0100 Update folder is fast-forward only

**Decision.** After a merge the user can click *Update folder*. Rigora fetches and moves the default branch forward with `git merge --ff-only --no-autostash --no-overwrite-ignore`. It stops, and says why, when another branch is checked out, when the folder has commits that GitHub does not have, or when a file of the user is in the way: one that is changed and not committed, or one that Git does not know. That includes an ignored file such as `.env.local`: by default Git writes over it without a word.

**Why.** Until the folder has the merge, the problem still shows as open. A fast-forward cannot lose work and cannot make a merge conflict. Changes in other files do not stop it: *Add to AGENTS.md* and *Ignore* make such changes themselves, and someone who does not know Git would be stuck at the last step.

**Alternatives.** `git pull`: can start a merge that a non-programmer cannot finish. Stashing: work seems to disappear.
