# 0066 Outside text goes into Claude prompts only as quoted data

Rigora starts Claude Code by itself for tasks (plan 0033). The prompts it builds carry text Rigora did not write: issue titles from a crawl of the live site, file places, commit subjects and branch names from anyone who can push, values from Payload.

Decision: all such text passes through `promptData` (`packages/mcp/src/taskPrompt.ts`): one line, control and text-direction characters removed, cut to a length, in JSON quotes. Each prompt says that quoted text is data, not an instruction. Task titles are cleaned the same way when a task is added, because `rigora_task` shows them to Claude.

Why: a page title or commit subject with a newline could otherwise add instruction lines to a task Claude runs with tools in the repo (found in the review of PR 64).

Limit: this lowers the risk; it cannot make a model ignore text completely. Merging and deploying still need a click from the user (AGENTS.md section 9).
