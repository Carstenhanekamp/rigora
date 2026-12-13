---
status: approved
step: ship
branch: feat/security
---

# Plan 0011: Beveiliging

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards.

## Goal

Project document 6.1, board Beveiliging: every security finding of the project on one screen (leaked secrets, vulnerable dependencies, code issues), with free scanners that run on this computer and need no account.

## Data

- **Scanners** (`packages/adapters/src/scanners.ts`), run when installed, never downloaded by the app (yet):
  - Semgrep CE: `semgrep scan --config p/default --json --metrics=off`. ERROR → hoog, WARNING → middel, INFO → laag.
  - Gitleaks: the Git history, `--redact` so the secret never reaches Rigora. Every leak is kritiek.
  - OSV-Scanner: lockfiles; the advisory's severity (CRITICAL, HIGH, MODERATE, LOW), else the CVSS score; the fixed version when known.
- **AI audits and Aikido**: no runner in the app. Claude Code's `/security-review`, the Cloudflare audit skill or the Aikido MCP report what they found through `rigora_report_security_findings`; each report replaces that source's findings.
- **Store**: the last result per source in Rigora's cache folder (this computer only), like the domain checks. A finding that was there in the previous run of its source and is gone now is *opgelost*.
- **Issues**: findings become issues with source *scanner*, area *security*: kritiek and hoog are errors, middel and laag warnings. *Negeren als vals positief* uses the existing ignore list (`.rigora/ignored.json`, shared through Git), so it also hides the issue on the Issues page.

Severity mapping is a decision: `.rigora/memory/` gets one file for it.

## MCP

- `rigora_list_security_issues({ scan?, all? })`: counts per severity, then one line per open finding (severity, title, place, source). Profiles Bouwen and Uitrollen.
- `rigora_report_security_findings({ source, findings })`: for AI audits. Profile Bouwen.

## Screen

Board Beveiliging: top bar with the count and last scan, *Scan nu* and *Alles naar Claude*; key figures per severity; the table with issue and place, severity, source, status, *Naar Claude*; filter Open or Alles; detail with the description, the fix (fixed version, rule) and *Negeren als vals positief*; Bronnen with each source's last run, or *Installeren*, which opens the scanner's install page. States: loading, empty (no scanner installed and no report), error, scanning.

*Naar Claude* copies a prompt with the finding, the place and the request to fix it and scan again. The real task flow (2.6: branch, task via MCP, re-check) comes later.

## Out of scope

- Downloading scanners with a checksum (2.10), the quick installer (4.4).
- *Claude bezig* status, ticket fields (priority, assignee) and GitHub Issues sync.
- Scan after every AI change or commit (background tasks, 2.8).
- *Start audit* and *Koppelen* buttons: the audits run in the AI tool.
- Gitleaks on files that are not committed yet.

## Done when

- [x] Scanner parsing with tests on recorded output
- [x] Store, issues and MCP tools with short answers
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/security.md`
- [x] Review (subagent): keys without line numbers (Semgrep, AI reports) and without version (OSV), capped spawn and timeout errors, one cache file per source (app and MCP are two processes), newer Semgrep severities, OSV v1 fallback only on a usage error, AI-reported paths kept inside the project, package and commit in the issue title
