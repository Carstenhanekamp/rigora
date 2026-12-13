---
date: 2026-12-13
status: accepted
---

# 0014: Four severities on Beveiliging, two in the issue model

**Decision.** Security findings keep the scanner's four levels (kritiek, hoog, middel, laag) on the Beveiliging screen. On the Issues page and in the scores they become the issue model's two: kritiek and hoog are errors, middel and laag are warnings. Every leaked secret from Gitleaks is kritiek.

**Why.** The board for Beveiliging asks for four levels, and scanners report them, while the issue model (2.5) and the score formula only know errors and warnings. Mapping at the edge keeps one issue model and still shows the detail where it matters. A leaked secret is exploitable as soon as the repo is readable, whatever the scanner calls it.

**Alternatives.** Four levels in the issue model: changes the scores and every screen for one source. Only two levels everywhere: loses the difference between a critical and a medium dependency advisory.
