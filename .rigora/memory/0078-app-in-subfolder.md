---
status: accepted
date: 2026-12-16
---

# 0078: A folder without an app opens the Next.js app inside it

**Decision.** When the opened folder has no app framework in its `package.json` and is no monorepo, Rigora looks for Next.js apps at most two folders deep. One: that folder becomes the project. Several: the user picks. None: the folder opens as it is. `rigora mcp` does the same when there is one; with several it stays in the folder it was started in, because it cannot ask.

**Why.** The index skips a subfolder that is an app of its own, as that is usually a sandbox next to the real app. Without an app around it, it is the real one, and every screen was empty. Making the subfolder the project keeps every path, script and Git command as it is for any other project: tasks and Git already work from a subfolder of a repository, except the CI file (plan 0054).

**Alternatives.** Indexing the subfolder while the project stays the folder above: every module that reads `package.json`, runs a script or builds a route would need a second path. Only a message: one more step for something Rigora can see itself.
