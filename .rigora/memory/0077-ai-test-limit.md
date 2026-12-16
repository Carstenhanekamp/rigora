---
status: accepted
date: 2026-12-16
---

# 0077: A monthly limit on AI test questions, in requests, set by the user

**Decision.** Every question to every model is one request. Rigora counts them per calendar month and per computer, and refuses a whole test that does not fit in the user's limit (`aiLimit` in the app's settings, 200 by default, 0 to 10,000). The sidecar counts before the first request and one test after another; the screen only shows the numbers. Gemini gets a maximum answer length, like the other three.

**Why.** Tests cost money on the user's own accounts and had no limit other than the click. Requests and not euros: prices change and differ per provider, so an amount would look exact and be wrong. Per computer, because the keys are. A whole test or none: half a test gives a share that cannot be compared. Counting up front means a failed request counts too, so the count is never too low.

**Alternatives.** Choosing the model: a bigger model costs more and breaks the comparison with earlier tests. A count per project: the bill is per key. Reading usage from the providers: a different API per provider, with more rights than the test needs.
