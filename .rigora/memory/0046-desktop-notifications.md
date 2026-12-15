# 0046 Desktop notifications: the sidecar finds, the UI shows

Date: 2026-12-15

## Choice
Meldingen (plan 0036) uses the official `tauri-plugin-notification` (MIT/Apache-2.0). The sidecar finds the events and sends a `notice` event; the UI shows it through the OS when *Meldingen van de computer* and its kind are on. Only the computer's own notifications: e-mail and any server-side channel belong in `rigora-cloud`.

## Details
- Event sources that already exist: the task runner's exit (`onTaskEnd`), the before/after of `security.scan`, the cached `gh` runner every 5 minutes for CI, and the Domeinen cache (refreshed once a day). The two checks that cost something run only while switched on (`notices.set`).
- Timers live in the sidecar, not the webview: a hidden or minimised window may throttle its timers.
- CI: the first look after opening a project is the baseline, so a failure is told when it happens, not every start.
- Domains use the Domeinen warnings (registration 30 days, certificate 14) rather than 30 days for both: most certificates renew themselves 30 days ahead, so 30 would warn about every healthy Let's Encrypt certificate.
- A domain notice is told once per expiry date (keys kept in local storage, last 200).
- Computer notifications start off, so the OS permission prompt follows the user's click.

## Options
- Detect in the UI with its own timers: simpler, but timers in a hidden webview can stall.
- Persist a seen list for every kind: not needed; only domains repeat by nature.
