---
status: approved
step: done
branch: feat/finished-tasks
---

# Plan 0052: finished tasks leave the Bij Claude list

Asked by the user: merged pull requests stayed in the list for a week, next to failed tasks whose issues were solved by another pull request.

- A merged task goes once the merge is in the user's folder. With points under *Voor de deploy* it stays until *Weghalen*, so nobody loses them.
- A failed task goes when all its issues went along in a pull request that was merged after it failed. If an issue is still open after that, it shows *Naar Claude* again.
- *Weghalen* works on every finished task.
- `rigora_task` still lists the last finished tasks, for an AI client that asks what happened.

Done: a test for the rule, docs, the list checked in the preview.

Out of scope: a history screen, pulling the merge into the user's folder.
