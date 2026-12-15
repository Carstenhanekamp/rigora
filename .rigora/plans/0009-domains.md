---
status: approved
step: done
branch: feat/domains
---

# Plan 0009: Domeinen

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards.

## Goal

Project document 4.6, board Domeinen: for each domain of the project, one look tells whether DNS, SSL, registration and mail are right. Only checking: Rigora never changes DNS or the registrar. When something is wrong, it shows the exact record to add, with a copy button and a link to the DNS provider.

## Data

- **Domains**: `.rigora/config.json` → `domains: string[]` (shared via Git). *Domein toevoegen* and *Verwijderen* change only that key, through one queued writer in `packages/core/src/config.ts` (the MCP settings use it too).
- **Checks** (`packages/adapters/src/domains.ts`, Node `dns` and `tls`, `fetch` for RDAP):
  - DNS: CNAME, else A. The target is named when known (Vercel, Netlify, Cloudflare Tunnel, Cloudflare); no record is an error.
  - SSL: TLS handshake on 443 with the name as SNI. Invalid or expired is an error, under 14 days a warning.
  - Registration (registrable domain only): RDAP via the IANA bootstrap file, straight to the registry. Registrar and expiry; expired is an error, under 30 days a warning.
  - Mail (registrable domain, only when it has MX): SPF and DMARC missing are errors; DKIM is looked up under common selectors, and not finding it is a warning.
  - DNS provider from the NS records (Cloudflare, Vercel, TransIP, Route 53, ...) with a link to its DNS screen.
  - Fixes: a missing SPF or DMARC gives the TXT record to add. DMARC starts at `p=none` so no mail is lost while monitoring.
- **Cache**: the last result per project in Rigora's cache folder. The screen checks again when the result is older than a day (2.8: daily) or on *Controleer nu*.
- **Issues**: every failing check is an issue with source `domain`, area `domains` and key `domain:<check>:<name>`.

## MCP

- `rigora_check_domains({ fresh? })`: one line per domain (DNS, SSL days, registration days, mail), then the records to add. Profiles Bouwen and Uitrollen.

## Screen

Board Domeinen: top bar with *Controleer nu* and *Domein toevoegen*; key figures DNS, SSL, Registratie, Mail; a table per domain; a detail panel with the provider, the record to add (*Kopieer record*, *Open DNS bij …*), registration and *Verwijderen*. States: loading, empty (no domains: add one), checking, error per check, offline.

## Out of scope

- Notifications and the menu-bar background check (the board's "Melding bij problemen"): needs the notification plugin and a background runner; later.
- "Points to the right target": needs the hosting targets from 4.5; for now any record counts, and the target is shown.
- Scheduled checks for all client domains: agency edition, `rigora-cloud`.

## Done when

- [x] Checks with tests on recorded answers (no network in tests)
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/domains.md`
- [x] Review (subagent): offline decided by a well-known name, not by a broken domain; unchecked domains can be selected and removed; severity in the issue key; hand-typed names cleaned; SPF only for known mail hosts; RDAP body freed, clipboard errors, empty certificate, tokens
