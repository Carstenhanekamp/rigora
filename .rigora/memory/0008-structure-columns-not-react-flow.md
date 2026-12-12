---
date: 2026-12-12
status: proposed
load: on-request
---

# 0008: structure graph as three fixed columns, direct imports only

**Decision.** The Structuur screen draws the graph for one selected route as three fixed columns (Pagina → Componenten → Data en API) with SVG lines, in our own React code. A page's components are those imported directly by the page and its layouts, one level deep.

**Why.** That is what the board shows, and it reads at a glance. A fixed layout needs no layout engine and no dependency. One level keeps the graph to a handful of nodes; following every import would pull in the whole UI library on most pages.

**Rejected.** React Flow (MIT; the project document names it as an example): free layout, zoom and pan we do not need for three columns, and a sizeable dependency. Full transitive imports: too many nodes to read.
