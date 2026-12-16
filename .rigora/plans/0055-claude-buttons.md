---
status: approved
step: done
branch: feat/claude-buttons
---

# Plan 0055: one meaning for every Claude button

*Naar Claude* started a task on one screen and only copied a prompt on another, and said *Gekopieerd* in both cases. Decision 0080 sets the rule.

- One `SendButton` (`Tasks.tsx`): sends the task, says *Verstuurd*, and says why when it is off. Used on Overzicht, Issues, Beveiliging, Vindbaarheid and Hosting. Git, Blog and Verhuizen already sent and show the task's state at once.
- Beveiliging, Vindbaarheid and the readiness check on Hosting now send, and show the state of their task. Keys are those of Issues, so a task shows on both screens.
- Beveiliging sends at most 20 problems per task. Leaks in packages go with *Pakketten bijwerken*, the same button as on Issues.
- Componenten, Structuur, Database and Werkwijzen say *Kopieer opdracht*.
- Text from a scan or crawl goes into these prompts as quoted data, because Claude now runs them without the user reading them first.
- A copy that fails no longer holds a task back.

Done: tests for the prompts, checked in the preview, docs.

Out of scope: a field to type a wish on Componenten, Structuur and Database and send it as a task; sending a fix to the branch of a running feature.
