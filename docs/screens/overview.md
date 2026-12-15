# Overzicht

The start screen of a project: the key numbers, what happened in Git, and what needs attention.

- **Top bar**: the current branch and commit, when a file of the project last changed, *Claude Code verbonden* when Claude Code has Rigora's MCP server, *Open in editor*, which opens the project folder in VS Code (else it shows the folder in the file manager), and *Naar Claude*, which sends at most 20 open issues to Claude as one task, known leaks in packages separately (see [Taken bij Claude](../tasks.md)).
- **Strip**: routes (with the number of pages and API routes), components (with how many are near-duplicates), branches (with failing CI runs), and decisions (the Markdown files in `.rigora/memory`, with when the newest one last changed).
- **Activiteit**: commits per day over the last 14 days, yours and others' against Claude Code's (a commit counts as Claude Code's when it has the `Co-Authored-By: Claude` trailer or the Claude Code footer). Next to the total: the change against the 14 days before (shown when there were commits then). Hover a day for its numbers.
- **Taken bij Claude**: the task Claude is working on, with its steps and progress, then the ones waiting and the ones with a PR. *Alles* opens Issues.
- **Aandacht nodig**: the three most important open issues, errors first, and *Alle issues*. A decision that still says `[NOG INVULLEN]` is an issue *Besluit zonder reden*; *Aanvullen* opens it in Geheugen, side by side.
- **Omgevingen**: production (the default branch) and staging when a `staging` branch exists, with their CI and the host from Hosting (Vercel, Homeserver, …).
- **MCP-tools**: how many tools are on, against the advised maximum of 15, and the profile. It reads the project's settings only; the AI tools themselves are on MCP en AI-tools.

Without a project, this is where you open one.
