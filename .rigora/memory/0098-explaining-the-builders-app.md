---
date: 2026-12-20
status: accepted
---

# 0098 How Rigora explains the builder's own app

## Choice
Screens and plans that explain the builder's own app follow these rules:

1. **Start from the builder's question.** A view answers a question the builder has ("where does the text on this
   page come from?", "what happens if I change this collection?"). The graph is how we answer, not the starting point.
   A view is checked by answering its question using only what the screen shows.
2. **Data paths are how we teach.** Page → layout → component → API route → collection, with the server/client
   boundary drawn on the path. The builder asks for a route between two points, or everything upstream or downstream
   of one node. Plan 0067 is the pilot.
3. **Never show more certainty than we have.** Every line on screen comes from the index and opens the file and line
   behind it. What the index cannot follow is shown as a labelled gap ("not traced"), not left out. Words stay exact:
   "reaches", not "impact"; "no longer detected", not "fixed"; "not checked", not "clean".
4. **Explain on request, not in text.** The canvas stays clean (design rule 8). Detail opens when the builder clicks
   a node: what it is, where it comes from in the code, what it depends on and what depends on it.
5. **One view for the builder and for Claude.** A path the builder looks at can go into a Claude task, a
   `rigora_` tool answer and a PR in the same words, so both talk about the same picture.
6. **Findings are explained by their path.** An issue stays on the Issues page; its detail shows the path that
   makes it a problem (for example a client component that reaches the database).
7. **Tasks show what a good request looks like.** A task for Claude says what must not change, how we know it is
   done, and what still needs confirming, and the builder sees that before it is sent.

## Why
Rigora's builder often cannot read the code they are shipping. A tool that teaches them must be right, current and
traceable, or it teaches the wrong thing. Views computed from the index stay current with every save; claims tied to
a file and line can be checked; exploration the builder drives (pick a node, pick two ends) answers their question
instead of showing everything at once.

## Options
- **Drawn architecture diagrams of the user's app** (an AI reads the code and lays out boxes and arrows): an
  interpretation, not facts from the code, stale after the next commit, and it needs a layout engine decision 0008
  rejected. A shareable picture can still be made by Claude when the user asks; Rigora does not build it in.
- **Decorative views** (3D maps, animated walkthroughs, export cards): impressive, but they break the colour rules
  and do not help someone build.
- **Keep Structure as a plain map**: it shows what exists, but not how data moves or where the server/client line
  is, which is what builders get wrong.

Code from other projects is not copied; a file ever ported nearly as-is keeps its licence notice.
