# Vindbaarheid

How well search engines and AI answers can find the live site, per page and for the site as a whole. Rigora reads the site the way a crawler does and never changes it.

## Where the data comes from

- **The site address**: the production URL on Hosting, else the first domain on Domeinen. Without either, the screen asks for one.
- **The crawl**: `robots.txt`, `sitemap.xml` (the ones robots.txt names, else `/sitemap.xml`, one level of sitemap index), `llms.txt`, the home page over `http://`, and the pages: the home page, the static routes from the project index and the sitemap's pages on the same host, at most 50, four at a time.
- **Speed**: PageSpeed Insights without a key, for the home page only, on mobile. Field data from real visitors when Google has it, else one lab run. Without a key Google shares a small daily quota between everyone, so speed is often *Onbekend*; the rest of the crawl does not depend on it.
- **Where a page lives**: its route in the index. A dynamic route that reads a Payload collection is *CMS* (the collection is named), anything else is *Code* (the route file). *Open in editor* opens that file.

Rigora crawls again when the last crawl is older than a day, or on *Opnieuw crawlen*. The last report stays in Rigora's cache folder, on this computer only.

## Tabs

- **Overzicht**: health (the mean SEO score of the indexable pages), pages, problems, AI search crawlers, Core Web Vitals; *Eerst oplossen* with the problems by impact; *Bronnen* with what was read and what is not connected.
- **Pagina's**: every crawled page with its status (Indexeerbaar, Uitgesloten with noindex, Doorgestuurd, Fout) and SEO and GEO score. The detail shows the Google snippet, the title and description length, every rule per group, the structured data and where the page lives.
- **Techniek**: crawled URLs, errors and warnings with the pages they hit, Core Web Vitals; problems per category, and the site checks that passed.
- **AI-zichtbaarheid**: which AI crawlers robots.txt allows (training crawlers are shown, never counted as a problem), llms.txt, structured data, the GEO score and the signals AI answers use.

## Rules

| Group | Rule | Error | Warning |
|---|---|---|---|
| Zoekmachines | Title | missing | under 30 or over 60 characters |
| | Meta description | missing | under 50 or over 155 characters |
| | H1 | not exactly one | |
| | Alt text | | an image without `alt` (`alt=""` is fine) |
| | Internal links | | fewer than 2 in the content, or fewer than 2 pages linking here |
| Techniek | Status | not 200 | |
| | Canonical | points to another page | missing |
| | Sitemap | page missing from sitemap.xml | |
| | robots.txt | page blocked for Googlebot | |
| | Redirects | | a chain of 2 or more |
| | Mobile, HTTPS | | no viewport; `http://` resources on an https page |
| AI-antwoorden | Content | | no question headings, no lists, no numbers, no external sources |
| | Structured data | FAQPage missing on a FAQ page | no JSON-LD; Article without `dateModified`; article without author or date |
| Site | | no sitemap.xml; not on https | no robots.txt or no sitemap in it; http does not go to https; an AI search crawler blocked; Core Web Vitals not good |

The content is read from `<main>`, else from the body without header, nav and footer. Scores follow the board: 100 minus 18 per error and 7 per warning; SEO over Zoekmachines and Techniek, GEO over AI-antwoorden. Pages with noindex, a redirect or an error get no score.

Every problem is one issue on the Issues page (source *findability*), with all pages it hits.

## MCP

`rigora_findability({ page?, fresh? })`: one line with health and GEO, one line per problem with its pages and file, then AI crawlers, llms.txt and speed. With `page`, that page's rules. On in the Bouwen and Uitrollen profiles.

## Not yet

- Google Search Console and Bing Webmaster Tools (clicks, queries, indexing, AI citations): they need OAuth with a client secret, and Rigora ships none (decision 0021b).
- Test questions to ChatGPT, Gemini, Perplexity and Claude.
- Focus keywords, LCP per page, broken links to pages outside the crawl, several sites per project, a crawl schedule.
