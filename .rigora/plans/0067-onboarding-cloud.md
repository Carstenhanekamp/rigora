---
status: approved
step: done
branch: feat/onboarding-cloud
---

# Plan 0067: Cloud as a coming choice, calmer onboarding header

The maintainer asked for *Cloud* as a third, coming option on step *Start*, and found the "r" mark with the word *Rigora* next to the macOS traffic lights ugly. Decision 0098 (supersedes the Cloud line of 0061).

## Steps

1. `Onboarding.tsx`, step *Start*: a third `Choice` *Cloud* under *Self-hosted*, disabled with the *Soon* badge, a cloud outline icon in the same 20×20 stroke style, text "Rigora runs it for you. Nothing to host, also for teams." No link, button, price, plan, sign-in or account: those belong in `rigora-cloud` (AGENTS.md sections 1 and 2).
2. `Onboarding.tsx`, top bar: drop the mark and the word. The strip stays as the window drag region with *Skip* on the right; the heading *Welcome to Rigora* carries the name.
3. Decision 0098, docs `docs/screens/onboarding.md` step 1.

## Out of scope

Anything that makes Cloud work: sign-in, accounts, pricing, links to the hosted service.
