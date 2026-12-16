---
status: approved
step: done
branch: feat/open-subfolder
---

# Plan 0054: open the app in a subfolder

The user opened a repository whose website is in `site/`. Rigora showed an unknown framework and zeros, with nothing that said why.

- `findApps` in `packages/core`: the Next.js apps at most two folders deep, when the opened folder is no app or monorepo itself.
- The app (folder, clone, recent project, last project at start): one app opens right away, several give a choice. An old entry in the recent projects moves along.
- `rigora mcp` started in such a folder uses the one app too, so it shares tasks, memory and settings with the app.
- Found on the way, for a project in a subfolder of its repository: comparing the data model with a branch failed, and the CI file was written where GitHub never reads it. The first is fixed, the second is refused with the reason.

Done: tests for what is found and what is left alone, checked in the preview, docs.

Out of scope: a CI file for a project in a subfolder, one project with several apps, monorepos (they open at their root as before), apps with another framework in a subfolder.
