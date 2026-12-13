---
status: approved
step: ship
branch: feat/findability
---

# Plan 0020: Vindbaarheid

Pre-approved by the maintainer for the parallel v2 run; reviewed afterwards.

## Goal

Roadmap v2 "Findability" (project document 5.1, 5.2), boards Vindbaarheid, VindPaginas, VindTechniek and VindAI as four tabs of one screen: how well search engines and AI answers can find the site, per page and for the site as a whole, with the rule that failed, the pages it hits and the file to change. Only reads; Rigora never changes the site.

## Data

- **Site address**: the production environment's `url` in `.rigora/config.json` (Hosting), else the first domain under `domains` (Domeinen) as `https://<domain>`. Without either: an empty state that points to Domeinen.
- **Crawl** (`packages/adapters/src/crawl.ts`, a `Web` abstraction like Domains' `Net`): `robots.txt`, `sitemap.xml` (the ones robots.txt names, else `/sitemap.xml`; one level of sitemap index), `llms.txt`, `http://` of the home page (does it go to https), and the pages. Pages are the home page, the static page routes of the index and the sitemap's URLs on the same host, at most 50, four at a time, redirects followed by hand (at most 5) so chains are counted. Decision 0021a: the rules read the live HTML, the index only maps a page to its file.
- **PageSpeed**: the public PageSpeed Insights API without a key, for the home page only, mobile, only on a click (*Crawlen*, *Opnieuw crawlen*) or `fresh` in MCP, never on the automatic crawl, and only after the home page answered. Field data (CrUX) when Google has it, else the lab run. A rate limit or timeout leaves speed unknown, not an error.
- **Rules** (`packages/checks`, pure functions, an HTML example per rule in the tests):
  - Zoekmachines: title present and 30–60 characters, meta description present and 50–155, one H1, alt text on every image, at least 2 internal links in the text and 2 from other pages.
  - Techniek: status 200, canonical present and pointing to itself, in the sitemap, not blocked by robots.txt, redirect chain, viewport, no `http://` resources on an https page.
  - AI-antwoorden: headings as questions, lists, concrete numbers, external sources, structured data, FAQPage on FAQ pages, author and date on articles, `dateModified` in Article data.
  - Site: robots.txt found and naming the sitemap, a sitemap, https and http→https, AI search crawlers (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, PerplexityBot) allowed; training crawlers (GPTBot, ClaudeBot, Google-Extended) are shown, never flagged.
  - Scores as on the board: 100 − 18 per error − 7 per warning; SEO over Zoekmachines and Techniek, GEO over AI-antwoorden. Health is the mean SEO score of the indexable pages. A page with `noindex`, a redirect or an error status gets no score.
- **Where it lives**: the page's route from the index (`matchesRoute`); a dynamic route that reads a Payload collection is *CMS* (collection named), else *Code* (the route file).
- **Cache**: the last report per project in Rigora's cache folder; the screen crawls again when it is older than a day or on *Opnieuw crawlen*.
- **Issues**: every failing rule is one issue (all pages it hits together), source `findability`, area `findability`, key `findability:<rule>:<severity>`.

## MCP

`rigora_findability({ path?, page?, fresh? })`: one line with site, pages, health and GEO; then one line per problem (severity, title, pages, file); AI crawlers, llms.txt, speed. With `page`: that page's rules. Profiles Bouwen and Uitrollen.

## Screen

Top bar *Vindbaarheid* with *Opnieuw crawlen*; tabs Overzicht, Pagina's, Techniek, AI-zichtbaarheid.

- Overzicht: key figures (health, pages, errors, AI crawlers), *Eerst oplossen* (problems by impact), *Bronnen* (what is read and what is not connected), Zoekprestaties as an empty state *Search Console niet gekoppeld*.
- Pagina's: filter (Alle, Met problemen, Uitgesloten), search, table with SEO and GEO score; detail with the Google snippet, title and description length, both scores, the rules per group, structured data, where it lives and *Open in editor*.
- Techniek: key figures (crawled URLs, errors, warnings, Core Web Vitals), categories with counts, problems with their pages, checks that passed when a category is clean.
- AI-zichtbaarheid: key figures (AI crawlers, llms.txt, structured data, GEO), the crawler list read from robots.txt, AI signals (llms.txt, Organization, Article, FAQPage, dates).

States: loading, no site address, crawling, crawl failed (offline), error.

## Out of scope

- Google Search Console and Bing Webmaster Tools (clicks, queries, indexed pages, AI citations): OAuth needs a client ID and secret; Rigora ships no secret and no hosted service (decision 0021b). Shown as *niet gekoppeld*.
- AI test questions (ChatGPT, Gemini, Perplexity, Claude): needs the user's AI tool or keys and a runner; a later plan.
- Focus keyword per page: comes from Search Console.
- Changing robots.ts from the crawler toggles, *Naar Claude*, *Bewerk in Content*: the screen opens the file instead.
- Several sites per project, crawl schedule (nightly, after each deploy), LCP per page, broken-link checks on every link.

## Done when

- [x] Rules with an HTML example each, crawl and PageSpeed on recorded answers (no network in tests)
- [x] MCP tool with a short answer
- [x] Screen with four tabs, loading, empty and error states
- [x] Issues on the Issues page
- [x] Docs page `docs/screens/findability.md`
