---
date: 2026-12-12
status: accepted
load: on-request
---

# 0007: BlueOak-1.0.0 is allowed for dependencies

**Decision.** Dependencies under BlueOak-1.0.0 may be used, also at runtime. Today that is `minimatch` and `@isaacs/nonrecursive-glob-match`, which come in through `ts-morph` (decision for the index, plan 0002).

**Why.** BlueOak-1.0.0 is a permissive licence (like MIT, with an explicit patent grant) and is compatible with AGPL-3.0. Avoiding it would mean dropping ts-morph.

**Rejected.** Replacing ts-morph with the bare TypeScript compiler API to avoid the transitive dependencies (more code to write, for no licence gain).
