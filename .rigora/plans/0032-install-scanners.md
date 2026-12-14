---
status: approved
step: check
branch: feat/install-scanners
---

# Plan 0032: Rigora installs the scanners

Self-approved under the autonomous run.

## Goal

*Installeren* on the Beveiliging screen installs Gitleaks, OSV-Scanner and Semgrep CE itself, instead of opening their install pages.

## Steps

1. Adapter (`packages/adapters/src/scanners.ts`):
   - `toolsDir()`: Rigora's own folder for tools (macOS `~/Library/Application Support/rigora/tools`, Windows `%LOCALAPPDATA%\rigora\tools`, Linux `$XDG_DATA_HOME/rigora/tools`).
   - `scannerPath` also looks there, after the user's own install.
   - `installScanner(s)`:
     - Gitleaks 8.30.1 and OSV-Scanner 2.7.1: download the official release for this OS and processor from GitHub, check its SHA-256 against the value in the code, unpack with `tar` (also on Windows 10+, which reads zip).
     - Semgrep CE 1.189.0: a private Python environment (`python -m venv`) with `pip install semgrep==1.189.0`. Needs Python 3.10+; without it the error says so.
2. Sidecar: `security.install` with `scanner`, on the user's click only; returns the overview.
3. Screen: *Installeren* runs it, shows *Installeren…*, then *Actief*; an error shows like other errors on the screen.
4. Tests: wrong checksum installs nothing; a good download gives a working path; the asset per OS and processor. Docs: `docs/screens/security.md`.

## MCP

None new. Installing runs only on a click in the app; `rigora_list_security_issues` already names missing scanners.

## Done when

The three buttons install on macOS; tests and CI green.

## Out of scope

Updating installed scanners to newer versions, bundling them in the app download (decision 0034), Semgrep on Intel Macs (no wheel).
