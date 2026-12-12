---
status: accepted
date: 2026-12-12
---

# 0009: component cards show a sketch, not a live preview

**Context.** Project document 3.3 asks for a live preview per component, Storybook-like. Rendering a user's components needs their whole build (Next.js, Tailwind config, providers, data), a sandboxed webview and error isolation per component.

**Decision.** For the MVP, a card shows a sketch built from the JSX: the outermost HTML tag and the first literal text. The live sandbox moves to a later slice.

**Why.** The overview's job is reuse: which component exists, where it is used, which ones are near-duplicates. That works without rendering. A sandbox is a project of its own and would block slices 4–7.

**Rejected.** Running the user's dev server and screenshotting each component: slow, needs routes per component, and runs user code.
