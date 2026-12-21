# Overview

The start screen of a project: the key numbers, what happened in Git, and what needs attention.

- **Top bar**: the current branch and commit, when a file of the project last changed, *Claude Code connected* when Claude Code has Rigora's MCP server, *Open in editor*, which opens the project folder in VS Code (else it shows the folder in the file manager), and *Send to Claude*, which opens a window with at most 20 open issues to send to Claude as one task, known leaks in packages separately (see [Claude tasks](../tasks.md)).
- **Strip**: routes (with the number of pages and API routes), components (with how many are near-duplicates), branches (with failing CI runs), and decisions (the Markdown files in `.rigora/memory`, with when the newest one last changed).
- **Activity**: commits per day over the last 14 days, yours and others' against Claude Code's (a commit counts as Claude Code's when it has the `Co-Authored-By: Claude` trailer or the Claude Code footer). Next to the total: the change against the 14 days before (shown when there were commits then). Hover a day for its numbers.
- **Claude tasks**: the task Claude is working on, with its steps and progress, then the ones waiting and the ones that wait for you, each with its next step. A click opens the page of the task; *All* opens Issues.
- **Needs attention**: the three most important open issues, in the order of Issues, with the screen each belongs to; a click opens that issue. Under them how many of the eight checks ran, so an empty list is not read as clean. A decision that still says `[TO FILL IN]` is an issue *Decision without a reason*; *Fill in* opens it in Memory, side by side.
- **Environments**: production (the default branch) and staging when a `staging` branch exists, with their CI and the host from Hosting (Vercel, Homeserver, …).
- **MCP tools**: how many tools are on, against the advised maximum of 15, and the profile. It reads the project's settings only; the AI tools themselves are on MCP and AI tools.

Without a project, this is where you open one.

## Menu bar (macOS)

While Rigora runs, its item in the macOS menu bar shows what it is working on, from any app:

- **Item**: the title of the running Claude task and its step (`AI visibility: Welke vragen… 1/5`), `+2` when more runs, the name of Rigora's own work when no task runs, *Your turn*, *Plan ready* or *Ready for review* (orange) when a task waits for you, and *Done* (green) for five seconds after a task finishes. With nothing going on it is only the Rigora ring. The ring turns while something runs, and stands still with Reduce Motion on.
- **Panel**: a click opens the running task with its steps, the other work with how long it runs, what waits for you and what is up next, and how many tasks finished today. *Open Rigora* brings the window forward; a click on a task opens its page, and *Claude tasks* opens Issues. Escape or a click elsewhere closes it. Nothing in the panel merges, deploys or stops a task.

Closing the window keeps Rigora running, so the item stays up to date; click Rigora in the Dock to get the window back, or quit with ⌘Q. Windows and Linux have no menu bar item yet.
