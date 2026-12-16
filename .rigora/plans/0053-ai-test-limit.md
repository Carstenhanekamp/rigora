---
status: approved
step: done
branch: feat/ai-test-limit
---

# Plan 0053: a monthly limit for the AI test questions

Asked by the user: which models do the test questions use, and how can Rigora limit them.

- `packages/mcp/src/aiUsage.ts`: the count of this month, and taking requests before a test starts.
- *Instellingen › Koppelingen › Maandlimiet*, adjustable, 200 by default.
- Under *Testvragen*: what a test costs and what is used. *Nu testen* is off when the test does not fit.
- A maximum answer length for Gemini.

Done: tests for the count and the refusal, docs, checked in the preview.

Out of scope: choosing a model, amounts in euros, a limit per project. No change to `rigora_findability`: it never starts a test.
