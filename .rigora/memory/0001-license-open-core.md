---
date: 2026-12-12
status: accepted
load: always
---

# 0001: AGPL-3.0, open core with two repositories

**Decision.** The public repository `rigora` is AGPL-3.0-only and contains the complete product: desktop app, sidecar, MCP server, checks, adapters, the self-hostable server and docs. `packages/protocol` is MIT. Website, payments, accounts and hosted-cloud operations live in the private `rigora-cloud`.

**Why.** No one can sell the app closed-source, while every feature stays free. Payment is for management and always-on services, not for features. Without a separate commercial license, the project keeps the option of free Windows signing through the SignPath Foundation, which requires an OSI license without dual licensing.

**Consequences.** No paywalls in AGPL code. A CLA from the first outside contribution keeps the option of a commercial license open. `scripts/guard.mjs` and CI enforce the split.
