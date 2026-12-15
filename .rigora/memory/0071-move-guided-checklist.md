# 0071 Verhuizen is a guided checklist; Rigora never moves data or DNS

The Hosting board has a *Verhuizen* card (Vercel → VPS) with five steps: readiness on the new target, deploy side by side, database and uploads, DNS, turn off the old target.

Decision: Rigora keeps the checklist, not the work. *Start verhuizing* (the user's click) writes `hosting.move` in `.rigora/config.json` (`from`, `to` with target and address, `started`, `done`). The readiness step is klaar when the existing readiness check passes on the new address; the side-by-side step also turns klaar when GitHub shows a successful deploy on the new host after the start. The other steps are klaar when the user clicks *Klaar*. Three steps have *Naar Claude*: a task to fix readiness, to make the project deploy to the new target next to the old one, and to write the runbook for database export/import and copying uploads. Claude writes code and a runbook; it does not run them against production.

DNS is only read: the A, AAAA and CNAME lookups of Domeinen, shown as now against needed. Rigora has no registrar or DNS API and writes no record (AGENTS.md section 9). *Verhuizing afronden* (the user's click, only when all five steps are klaar) makes the new target production in the config, keeping production's branch and address, and clears the move in one write; *Stoppen* clears it after a confirm.

Why: moving data and DNS is irreversible and host-specific; a wrong step takes a site down. A checklist with Claude tasks covers the common case with no host tokens, and keeps every risky action with the user.

Limit: "needed" DNS comes from the new target's address (A or AAAA for an IP, ALIAS/ANAME for an apex on a name, else a CNAME). Hosts like Vercel name their own records in their dashboard.
