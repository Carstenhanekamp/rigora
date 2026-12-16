---
status: approved
step: build
branch: feat/activity
---

# Plan 0051: see what is running

Asked for by the user: after *Scan nu* and a visit to another page, nothing showed that the scan was still running, and there was no place that lists what runs.

## What

- The sidecar knows what runs: long calls (crawl, AI test, domain check, checks, installs, Ophalen, staging, sign-in) and every scanner, also when Rigora started it itself. RPC `activity.get` and the notification `activity.changed`, only for the open project. Calls that finish within half a second never show.
- The same long call with the same parameters runs once: a second one gets the first one's answer. So coming back to a page cannot start a second crawl, or a second AI test that costs money.
- Sidebar: above the index card, a card *Bezig* with one row per running action and how long it runs, the task at Claude too. A click opens its page. The card is only there while something runs.
- Beveiliging, Domeinen, Vindbaarheid, Werkwijzen and Git show the running action again after a visit to another page, and its result when it ends. Beveiliging shows it per scanner under Bronnen.

## Out of scope

Stopping a scan, progress in percent, a history of what ran.

## Done

Tests for the registry and the shared call; docs; checked in the preview with a real scan.
