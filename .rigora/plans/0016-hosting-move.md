---
status: approved
step: done
branch: feat/hosting-move
---

# Plan 0016: Verhuizen

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards. Builds on Hosting (plan 0014) and follows the staging wizard (plan 0015): a guided flow that makes Claude tasks.

## Goal

Board Hosting, card *Verhuizen · Vercel → VPS*: move production from its host to another target, step by step. A guided checklist, not automation. See `.rigora/memory/0071-move-guided-checklist.md`.

## Data

`hosting.move` in `.rigora/config.json`: `{ from, to: { target, url }, started, done }`. Environments stay one per kind, so the new target and its address are picked on the card (the same targets as *Nieuw doel*).

## Steps

| Step | Klaar when | Action |
|---|---|---|
| Readiness-check op het nieuwe doel | the readiness check passes on the new address | Naar Claude (what is missing) |
| Parallel uitrollen en testen | the user marks it, or GitHub shows a successful deploy on the new host after the start | Naar Claude, Klaar |
| Database en uploads overzetten | the user marks it | Naar Claude (runbook), Klaar |
| DNS omzetten | the user marks it | DNS now against needed (read only), Klaar |
| Oude doel uitzetten | the user marks it | Klaar |

*Bezig* is a step whose Claude task is queued or running. *Verhuizing afronden* (only when all are klaar) makes the new target production in the config and clears the move. *Stoppen* clears it after a confirm. All prompts quote outside text with `promptData`.

## MCP

No new tool. `rigora_hosting` adds one line: `Move: Vercel → VPS, step 2 of 5 (…)`.

## Out of scope

- Moving data, changing DNS, registrar APIs, turning off the old host: the user does these.
- Host-specific DNS records (Vercel's own A/CNAME values).
- More than one move at a time, staging moves.

## Done when

- [x] Move state, readiness-based and deploy-based step state, DNS read-only, with tests
- [x] Card on Hosting with start form, steps, afronden and stoppen
- [x] MCP line in `rigora_hosting`
- [x] Docs in `docs/screens/hosting.md`, decision 0071
