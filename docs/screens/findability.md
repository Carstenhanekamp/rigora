# Vindbaarheid

How well search engines and AI answers can find the live site, per page and for the site as a whole. Rigora reads the site the way a crawler does and never changes it.

## Where the data comes from

- **The sites**: the list you set with the site menu in the top bar (*Sites beheren…*), at most 5 addresses, saved in `.rigora/config.json` under `findability.sites` and shared through Git. Each entry is an `https://` or `http://` address, kept as its origin (`https://voorbeeld.nl/blog` becomes `https://voorbeeld.nl`); `www.voorbeeld.nl` and `voorbeeld.nl` count as one site. Rigora refuses anything else, in the app and in the sidecar; a hand-edited list is cleaned when read.
- **Without a list**: the production URL on Hosting, else the domains on Domeinen in order: the first whose home page serves HTML, else the first that answers. The *Sites* dialog starts with that choice; nothing changes until you save. Without any address, the screen asks for one.
- **The crawl**: `robots.txt`, `sitemap.xml` (the ones robots.txt names, else `/sitemap.xml`, one level of sitemap index), `llms.txt`, the home page over `http://`, and the pages: the home page, the static routes from the project index and the sitemap's pages, at most 50, four at a time. Sitemaps and redirects are only followed on the site's own host (with or without `www.`), and never to a loopback or private address. A site whose own name points to a loopback, private or link-local address is not crawled at all.
- **Speed**: PageSpeed Insights for the home page only, on mobile, and only when you click *Crawlen* or *Opnieuw crawlen* (or ask the MCP tool with `fresh`). Field data from real visitors when Google has it, else one lab run. Without a key Google shares a small daily quota between everyone, so speed is often *Onbekend*; the rest of the crawl does not depend on it. With your own key (set in [Instellingen](settings.md)) Google counts the requests on your own free quota; *Bronnen* then says *Eigen sleutel*, otherwise it has an *Instellen* button, and the Core Web Vitals tile says where to set one.
- **Bing Webmaster Tools** (decision 0030): with your own API key from Bing Webmaster Tools (*Settings → API access*), saved on *Instellingen* in the OS keychain under `api:bing`, per computer. Rigora asks Bing for your sites (`GetUserSites`) and uses the entry with the same host (with or without `www.`) as Bing stores it, for example `https://www.voorbeeld.nl/`; a site that is missing or not verified there shows *Site niet geverifieerd in Bing*. Then the daily clicks and impressions (`GetRankAndTrafficStats`) and the weekly rows of the top queries and pages (`GetQueryStats`, `GetPageStats`) of the last 28 days: clicks and impressions summed, the position averaged by impressions. Kept an hour per site in Rigora's cache folder. Bing's API has no AI citation data (Copilot citations are only in the Bing Webmaster Tools website), so Rigora shows none.
- **Google Search Console**: not connected (decision 0021b).

### What goes where

| When | Sent to | What |
|---|---|---|
| Automatic crawl (first visit, or the last crawl is older than a day) | the site's own host only | plain GET requests for the files and pages above, as a crawler with the user agent `Rigora` |
| *Crawlen* / *Opnieuw crawlen* click, or MCP with `fresh` | the site's own host, and `www.googleapis.com` (PageSpeed Insights) | the same GET requests; Google gets the home page's public address and, when set, your own PageSpeed key, nothing else |
| Overzicht tab or `rigora_findability`, only when a Bing key is set, at most once an hour per site | `ssl.bing.com` (Bing Webmaster API) | the site's URL and your API key (in the query string, as Bing asks); GET only |

No source code, file contents or project data leave the computer. The report stays in Rigora's cache folder.
- **Where a page lives**: its route in the index. A dynamic route that reads a Payload collection is *CMS* (the collection is named), anything else is *Code* (the route file). *Open in editor* opens that file.

Every site has its own crawl and its own report. The top bar has the tabs (on narrow windows they sit above the content), the site menu and *Opnieuw crawlen*; the automatic crawl only runs for the site shown. Rigora crawls again when the last crawl is older than a day (without PageSpeed), or on *Opnieuw crawlen*. The last report stays in Rigora's cache folder, on this computer only. Speed shows *Niet gemeten* until you click.

## Tabs

- **Overzicht**: health (the mean SEO score of the indexable pages), pages, problems, AI search crawlers, Core Web Vitals; *Eerst oplossen* with the problems by impact; *Zoekprestaties* with Bing's clicks, impressions and top 10 queries (with an empty state for no key, and for a site not verified in Bing); *Bronnen* with what was read and what is not connected.
- **Pagina's**: every crawled page with its status (Indexeerbaar, Uitgesloten with noindex, Doorgestuurd, Fout) and SEO and GEO score. The detail shows the Google snippet, the title and description length, the SEO and GEO score, the focus keyword, every rule per group, the structured data and where the page lives.
- **Focus-zoekterm**: what the page should be found on. Saved when you leave the field or press Enter, in `.rigora/config.json` under `findability.keywords` (per site and page path, at most 100 characters; empty removes it). With a keyword, two rules join Zoekmachines: every word of it in the title, and in the meta description (case and accents ignored, a warning each). They count in the page's SEO score and the health, not on the Issues page.
- **Naar Claude**: on every problem and every failing rule; copies a short prompt with the problem, the pages, the file and the keyword, to paste in Claude Code.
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
| | Sitemap | | page missing from sitemap.xml |
| | robots.txt | page blocked for Googlebot | |
| | Redirects | | a chain of 2 or more |
| | Mobile, HTTPS | | no viewport; `http://` resources on an https page |
| AI-antwoorden | Content | | no question headings, no lists, no numbers, no external sources |
| | Structured data | FAQPage missing on a FAQ page | no JSON-LD; Article without `dateModified`; article without author or date |
| Site | | no sitemap.xml; not on https | no robots.txt or no sitemap in it; http does not go to https; an AI search crawler blocked; Core Web Vitals not good |

The content is read from `<main>`, else from the body without header, nav and footer. Scores follow the board: 100 minus 18 per error and 7 per warning; SEO over Zoekmachines and Techniek, GEO over AI-antwoorden. Pages with noindex, a redirect or an error get no score.

Every problem is one issue on the Issues page (source *findability*), with all pages it hits, for every site's current report. With more than one site the title starts with the host (`docs.voorbeeld.nl: Meta-description ontbreekt`). The first site in the list keeps the issue keys it had alone, so what you ignored stays ignored when you add a site. The content heuristics (question headings, lists, numbers, external sources, structured data present) and the internal-link counts stay on this screen and in MCP only.

## MCP

`rigora_findability({ site?, page?, fresh? })`: one line with health and GEO, one line per problem with its pages and file, then AI crawlers, llms.txt and speed, and one Bing line (clicks, impressions, the top 3 queries) when the keychain has the key. On Windows `rigora mcp` cannot read the keychain, so the Bing line says there is no key. With `page`, that page's rules and its focus keyword. With several sites, one line per site comes first; `site` (a URL or host from the list) picks one, default the first. The list itself is set only in Rigora. On in the Bouwen and Uitrollen profiles.

## Not yet

- Google Search Console (clicks, queries, indexing): it needs OAuth with a client secret, and Rigora ships none (decision 0021b).
- AI citations from Bing (Copilot): only in the Bing Webmaster Tools website; Microsoft has announced an API, Rigora will read it once it exists.
- Test questions to ChatGPT, Gemini, Perplexity and Claude.
- Focus keywords, LCP per page, broken links to pages outside the crawl, several sites per project, a crawl schedule.
