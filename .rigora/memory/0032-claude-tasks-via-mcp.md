# 0032 Tasks for Claude are reported through MCP

Date: 2026-12-14

## Choice
Rigora knows what Claude is doing only from what Claude reports through the MCP tool `rigora_task`. Tasks live in one JSON file per project in the OS cache folder, written by the app (add, stop) and by `rigora mcp` (report).

## Options
- Read Claude Code's own session files: works without help from Claude, but reads private transcripts and breaks when their format changes. Codex and Cursor would each need their own reader.
- Start Claude from the app: needs a terminal or API key and takes control away from the user.
- Report through MCP (chosen): one way for every client that has Rigora's MCP server, no private files read, and the user stays in charge of when Claude runs.

## Consequences
- A task stays "In wachtrij" until Claude calls `rigora_task`. A client without Rigora's MCP server never moves it; the user can stop it.
- "Stoppen" cannot interrupt Claude; it answers the next `rigora_task` call with "stop".
- Two processes write the same file; writes are read-modify-write and rare, a lost update is possible but harmless.
- One more MCP tool; it is short and in every profile because any phase can receive a task.
