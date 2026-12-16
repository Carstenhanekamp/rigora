---
status: accepted
date: 2026-12-16
---

# 0080: Naar Claude always sends, Kopieer opdracht only copies

**Decision.** A button with *Naar Claude* in its name makes a task that Rigora starts, and then says *Verstuurd* or shows the state of the task. A button that only puts a prompt on the clipboard is called *Kopieer opdracht* and then says *Gekopieerd*. ⌘⇧C presses whichever of the two the top bar has.

**Why.** The same words did two things, so the user could not know whether Claude was working. Copying stays where a task cannot do the job: on Componenten, Structuur and Database the user still has to write what should change, and a failing check on Werkwijzen sits on the feature's branch, while a task starts from the default branch.

**Alternatives.** Everything a task: the three screens above would start Claude without a question to answer. Two buttons everywhere: more to choose from for the same result.
