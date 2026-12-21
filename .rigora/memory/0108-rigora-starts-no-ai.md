---
status: accepted
date: 2026-12-22
---

# Rigora starts no AI; it gives lines for your own agent

**Decision.** Rigora no longer runs Claude Code in the background (plan 0070, step 4). Every send button copies a line for the user's own agent: Rigora's prompt plus how to work with its MCP server. The agent opens the task with `rigora_task open` and calls `rigora_check` before it says it is done. The next step on a task is a line to copy. Settings keep the MCP connection and drop model, effort, second review and the resume place. Notices for a task come from the task list the app reads, so they work for agent tasks too.

**Why.** Two AIs on one problem (the user's agent and Rigora's run) gave two places to steer and two sources of truth. The user trusts their own agent's session; Rigora's value is showing and judging the work, which `rigora_check` does the same for every agent.

**Alternatives.** A setting that brings the background runs back: two code paths to keep correct, so not now. Keep the runs only for package updates: comes back as *Apply fix* for packages (step 5), without an AI.
