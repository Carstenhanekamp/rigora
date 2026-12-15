---
status: approved
step: done
---

# 0017: Branchgraaf with GitHub branches and a longer period

**Goal.** The graph showed only local branches with commits in the last 14 days, so branches that exist only on GitHub, a local copy behind GitHub, merged branches and older history were invisible.

## Steps

- [x] `readGit(root, days)`: read `refs/remotes/origin` too. A branch only there joins with `remote: "only"`; a local branch that is an ancestor of its origin copy shows that copy with `remote: "newer"`. The default branch keeps its own origin handling.
- [x] Period: `days` 14, 90 or 0 (all, capped at 2000 commits). `git.get` takes `days`; other screens keep 14.
- [x] Screen: a *Periode* segmented control on the Branchgraaf, loaded on demand; merged branches touched in the period get a row without commits; GitHub marks in the lane and the Branches table; month in day labels for longer periods.
- [x] Test: a repo with an origin-only branch, a local branch behind origin and a 40-day-old branch.
- [x] Docs: `docs/screens/git.md`.

## Out of scope

- More than 30 branches, other remotes than `origin`, a date picker.
- The MCP tool `rigora_git` keeps its 14-day view.
