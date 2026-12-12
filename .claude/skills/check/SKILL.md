---
name: check
description: Use after building and before opening a PR in Rigora. Runs guard, lint, typecheck and a security scan, and reviews the diff.
---

# Check

1. Run `pnpm guard`, lint and typecheck. Fix failures; never weaken a check to pass.
2. Run a security scan of the changed files (Aikido if available).
3. Review the full diff against `main`: anything from AGENTS.md section 1, new dependencies and their licenses, secrets, hand-built paths, MCP answers that are too long.
4. On failure: fix and repeat, at most 3 times. Then stop and report what is still failing.
