---
date: 2026-12-12
status: accepted
load: on-request
---

# 0003: macOS first, Windows as test machine

**Decision.** Development happens on the MacBook; the app is first built locally for own use, without a certificate. The Windows PC is used to test: pull, `pnpm tauri dev`, fix on a branch. CI builds macOS, Windows and Linux on every PR.

**Why.** The design is for macOS and a macOS build needs a Mac. Locally built apps get no quarantine flag, so no certificate is needed for own use. Testing on Windows early keeps WebView2 and path issues small.
