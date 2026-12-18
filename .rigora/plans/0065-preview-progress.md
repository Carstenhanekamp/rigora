---
status: approved
step: build
branch: feat/preview-progress
---

# Plan 0065: steadier preview loading on Components

Goal: on Components it is clear which cards are still loading their live preview and how many are left. Before,
each card swapped its sketch for the render at a random moment with no sign that anything was coming.

## Steps

1. A card whose preview is on its way pulses its sketch; when the render is ready, sketch and render cross-fade.
   No motion with reduced motion on.
2. The top bar adds `previews 12 of 18` while cards load: the cards that came into view, and how many of them
   have rendered or failed. It goes away when all are done. Cards out of view are not counted, as they do not load.
3. Docs: `docs/screens/components.md`, *When*.

Out of scope: building more than two at a time, or loading cards out of view.
