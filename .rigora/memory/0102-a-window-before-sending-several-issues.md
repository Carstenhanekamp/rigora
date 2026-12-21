---
status: accepted
date: 2026-12-21
---

# 0102 A window before sending several issues

**Decision.** *Send to Claude* on one issue still sends with one click (decision 0080). For two or more issues a window opens first: the list with checkboxes, what Claude should leave alone, when it is done and the full request. Rigora no longer puts the request on the clipboard by itself.

**Why.** One click could send 20 issues that nobody had looked at. Overwriting the clipboard was unexpected and only useful without Claude Code.

**Alternatives.** A window for every issue: one more click for the common case.
