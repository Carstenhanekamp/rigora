---
status: accepted
date: 2026-12-13
---

# 0021a: Findability rules read the live site, the index maps pages to files

**Decision.** The Vindbaarheid rules run on the HTML the production site serves, fetched like a search engine would. The project index is only used to name the file behind a page (the route, and whether a Payload collection fills it).

**Why.** Most of what the rules look at only exists after rendering: titles from a layout's template, `generateMetadata`, posts from Payload, JSON-LD built from data. Reading the source would miss all CMS pages and guess at the rest. Search engines and AI crawlers see the served HTML, so that is what is checked.

**Alternatives.** Rules on the source with ts-morph: works offline and before a deploy, but cannot see CMS content or computed metadata. The project's dev server: matches the branch, not what is live, and needs a running server.

**Consequence.** Without a production address there is nothing to check; the screen says so. A small HTML scanner (no parser dependency) reads the head, headings, links, images and JSON-LD.
