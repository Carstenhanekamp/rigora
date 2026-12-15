---
status: approved
step: done
branch: feat/notifications
---

# Plan 0036: Meldingen (desktop notifications)

Self-approved under the maintainer's go-ahead to build the designed screens (board Instellingen › Meldingen, and the *Melding bij problemen* box on Domeinen). Decision 0046 (`.rigora/memory/0046-desktop-notifications.md`).

## Goal

The computer tells you when something needs you while you work elsewhere: a build fails, Claude finishes a task, a scan finds a high or critical security issue, or a domain or certificate expires within 30 days. Only notifications of the operating system; e-mail and any server-side channel belong in `rigora-cloud` (AGENTS.md section 1). Nothing leaves the computer.

## Steps

1. Plugin: the official `tauri-plugin-notification` (MIT/Apache-2.0) in Rust, `@tauri-apps/plugin-notification` in the UI, `notification:default` in the capability. Works on macOS, Windows and Linux.
2. Sidecar (`apps/desktop/sidecar/notices.ts`): finds the events and sends one `notice` event per finding to the UI.
   - Claude klaar: the runner calls back when a run it started ends in *Klaar voor review*, *Klaar* or *Mislukt* (`onTaskEnd` in `runTask.ts`). Once per run, no polling.
   - Beveiliging: `security.scan` compares the findings before and after; new high or critical findings that are not ignored.
   - Build mislukt: only while it is switched on and a project is open, `readGitOverview` every 5 minutes through the existing cached `gh` runner. A branch whose CI turns *failed* (new branch head or was not failing) since the last look; the first look is the baseline.
   - Domeinen: only while switched on, the cached check is read hourly and refreshed when older than a day (the same rule as the Domeinen screen); the Domeinen warnings: registration within 30 days, certificate within 14 (decision 0046).
   - `notices.set { build, domain }` tells the sidecar which of the two checks to run, so nothing runs when they are off.
3. UI (`apps/desktop/src/notifications.ts`): settings per computer in `localStorage`; one listener shows a notice when *Meldingen van de computer* and its kind are on. A notice with a key (domains) is shown once per key, so an expiry date is not repeated every hour or start.
4. Instellingen › Meldingen: *Meld het als* (four switches) and *Waar* (*Meldingen van de computer*). The desktop plugin reports permission as granted; whether notifications show is the OS's per-app setting. The e-mail row of the board is left out (rigora-cloud).
5. Domeinen: *Melding bij problemen* in the side panel is the same domain setting (and switches on computer notifications).
6. Tests for the transitions and the dedupe; docs `docs/screens/settings.md`, `docs/screens/domains.md`.

## MCP

No tool: notifications are for the person at the computer, not for AI clients.

## Done when

With the switches on, each of the four events gives one OS notification and no repeat; with them off, no `gh` or domain checks run for it.

## Out of scope

E-mail (rigora-cloud), clicking a notification to open the screen (the desktop plugin has no click callback), tasks a client the user started reports (the user is watching that client), scans the MCP server runs.
