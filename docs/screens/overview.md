# Overzicht

The start screen of a project: the key numbers, what happened in Git, and what needs attention.

- **Top bar**: the current branch and commit, the time of the last index, and *Naar Claude*, which sends the open issues to Claude as one task (see [Taken bij Claude](../tasks.md)).
- **Strip**: routes, components, branches and decisions (the Markdown files in `.rigora/memory`).
- **Activiteit**: commits per day over the last 14 days, yours and others' against Claude Code's (a commit counts as Claude Code's when it has the `Co-Authored-By: Claude` trailer or the Claude Code footer). Hover a day for its numbers.
- **Taken bij Claude**: the task Claude is working on, with its steps and progress, then the ones waiting and the ones with a PR. *Alles* opens Issues.
- **Omgevingen**: production (the default branch) and staging when a `staging` branch exists, with their CI.
- **Aandacht nodig**: the three most important open issues, errors first, and *Alle issues*.

Without a project, this is where you open one. Not shown yet: the MCP tools in use.
