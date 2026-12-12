---
name: test
description: Use after checks pass in Rigora. Runs unit and end-to-end tests and lists what the maintainer should test by hand, including on Windows.
---

# Test

1. Run unit tests (Vitest). New logic gets new tests; checks get HTML examples per rule.
2. Run the Playwright tests for touched screens.
3. Index work: test against the example project in `fixtures/`.
4. Write a short manual test list in the PR: what to click on macOS, and what to check on the Windows PC (`docs/windows.md`).
