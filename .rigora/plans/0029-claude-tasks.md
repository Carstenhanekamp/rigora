# 0029 Taken bij Claude

step: done

## Goal
Show what Claude Code (or Codex) is doing for this project: a task sent with "Naar Claude" waits in a queue, runs with steps and progress, and ends with a PR. Boards: Overzicht ("Taken bij Claude") and Issues ("Bij Claude", "Claude bezig" / "In wachtrij" per issue).

## How it works (decision 0032)
- "Naar Claude" on an issue (or "Fouten naar Claude") adds a task and copies a prompt that names the task id.
- Claude reports through the MCP tool `rigora_task`: start with steps, a step done, done with the PR, or failed.
- Rigora never starts or stops Claude itself. "Stoppen" marks the task stopped; Claude gets that answer at its next `rigora_task` call.
- A task stays "In wachtrij" until Claude reports. Nothing leaves the computer.

## Steps
1. Protocol: `ClaudeTask` type.
2. `packages/mcp/src/tasks.ts`: read/add/stop/report in the cache folder (one JSON file per project), `formatTasks` for short answers. Tests.
3. MCP tool `rigora_task` (profiles design, build, ship). Tests.
4. Sidecar RPC `tasks.get`, `tasks.add`, `tasks.stop`.
5. Issues: per-row "Naar Claude" (adds a task), state chip instead of the button while a task runs, "Bij Claude" section with Stoppen and PR link. "Fouten naar Claude" adds one task.
6. Overzicht: "Taken bij Claude" card (running task with steps and progress, queue, PR), layout like the board: Activiteit + Taken, Aandacht nodig + Omgevingen.
7. Docs: docs/screens/overview.md, issues.md, docs/mcp tool list.

## MCP tool
`rigora_task`: without arguments the open tasks, one line each; with `task` the prompt; with `start`/`steps`, `step`, `done` (+ `pr`, `branch`) or `failed` an update, answered with one line.

## Done when
Sending an issue shows it as "In wachtrij"; a `rigora_task` start shows "Bezig" with steps on Overzicht and Issues within a few seconds; done with a PR shows "Klaar voor review" with a link; Stoppen works; loading, empty and error states; tests; docs.

## Out of scope
Reading Claude's own transcripts, tasks for the other "Naar Claude" buttons (structure, components, database: those ask the user to type their wish), notifications.
Starting Claude from the app came later in plan 0033.
