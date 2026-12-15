---
status: approved
step: done
---

# 0019: Sections in the sidebar

**Goal.** The sidebar showed one flat list. The boards (Main, Werkwijzen, Vindbaarheid) group the nav under headings: *Project*, *Bouwen en uitrollen*, *Groei en content*, *AI en koppelingen*.

## Steps

- [x] `apps/desktop/src/nav.ts`: the sections as a list of page ids in board order, and `groupNav(items)`. Empty sections are left out; a page that is in no section yet goes into a last group without a heading.
- [x] `Sidebar` (`packages/ui`) takes `NavSection[]`. Each section is a `role="group"` labelled by its heading (12 px, medium, `--text-3`, padding 10/8/2 as on the board). Headings are not focusable.
- [x] Test: `groupNav` order, empty sections and unknown pages.

## Out of scope

- The *Groei en content* pages (Vindbaarheid, Bezoekers, Blog, Content, Pakketten). They are built separately and join by adding their id to `nav.ts`.
- Collapsing sections.
