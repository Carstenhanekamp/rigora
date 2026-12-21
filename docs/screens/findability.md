# Findability

How well search engines and AI answers can find the live site, per page and for the site as a whole. Rigora reads the site the way a crawler does and never changes it.

## Where the data comes from

- **The sites**: the list you set with the site menu in the top bar (*Manage sites…*), at most 5 addresses, saved in `.rigora/config.json` under `findability.sites` and shared through Git. Each entry is an `https://` or `http://` address, kept as its origin (`https://voorbeeld.nl/blog` becomes `https://voorbeeld.nl`); `www.voorbeeld.nl` and `voorbeeld.nl` count as one site. Rigora refuses anything else, in the app and in the sidecar; a hand-edited list is cleaned when read.
- **Without a list**: the production URL on Hosting, else the domains on Domains in order: the first whose home page serves HTML, else the first that answers. The *Sites* dialog starts with that choice; nothing changes until you save. Without any address, the screen asks for one.
- **The crawl**: `robots.txt`, `sitemap.xml` (the ones robots.txt names, else `/sitemap.xml`, one level of sitemap index), `llms.txt`, the home page over `http://`, and the pages: the home page, the static routes from the project index and the sitemap's pages, at most 50, four at a time. On a larger site the top bar says how many it read, for example *50 of 312 pages*. A result older than a day is read again when you open the project. Sitemaps and redirects are only followed on the site's own host (with or without `www.`), and never to a loopback or private address. A site whose own name points to a loopback, private or link-local address is not crawled at all.
- **Speed**: PageSpeed Insights for the home page only, on mobile, and only when you click *Crawl* or *Crawl again* (or ask the MCP tool with `fresh`). Field data from real visitors when Google has it, else one lab run. Without a key Google shares a small daily quota between everyone, so speed is often *Unknown*; the rest of the crawl does not depend on it. With your own key (set in [Settings](settings.md)) Google counts the requests on your own free quota; *Sources* then says *Own key*, otherwise it has a *Set up* button, and the Core Web Vitals tile says where to set one.
- **Bing Webmaster Tools** (decision 0030): with your own API key from Bing Webmaster Tools (*Settings → API access*), saved on *Settings* in the OS keychain under `api:bing`, per computer. Rigora asks Bing for your sites (`GetUserSites`) and uses the entry with the same host (with or without `www.`) as Bing stores it, for example `https://www.voorbeeld.nl/`; a site that is missing or not verified there shows *Site not verified in Bing*. Then the daily clicks and impressions (`GetRankAndTrafficStats`) and the weekly rows of the top queries and pages (`GetQueryStats`, `GetPageStats`) of the last 28 days: clicks and impressions summed, the position averaged by impressions. Kept an hour per site in Rigora's cache folder. Bing's API has no AI citation data (Copilot citations are only in the Bing Webmaster Tools website), so Rigora shows none.
- **Google Search Console**: not connected (decision 0021b).

### What goes where

| When | Sent to | What |
|---|---|---|
| Automatic crawl (first visit, or the last crawl is older than a day) | the site's own host only | plain GET requests for the files and pages above, as a crawler with the user agent `Rigora` |
| *Crawl* / *Crawl again* click, or MCP with `fresh` | the site's own host, and `www.googleapis.com` (PageSpeed Insights) | the same GET requests; Google gets the home page's public address and, when set, your own PageSpeed key, nothing else |
| Overview tab or `rigora_findability`, only when a Bing key is set, at most once an hour per site | `ssl.bing.com` (Bing Webmaster API) | the site's URL and your API key (in the query string, as Bing asks); GET only |
| *Test now* click on AI visibility, never automatic, never from MCP | `api.openai.com`, `generativelanguage.googleapis.com`, `api.perplexity.ai`, `api.anthropic.com`: only the providers whose key is set in Settings | the text of each test question, with that provider's key; nothing else about the project or the site |

No source code, file contents or project data leave the computer. The report stays in Rigora's cache folder.
- **Where a page lives**: its route in the index. A dynamic route that reads a Payload collection is *CMS* (the collection is named), anything else is *Code* (the route file). *Open in editor* opens that file.

Every site has its own crawl and its own report. The top bar has the tabs (on narrow windows they sit above the content), the site menu and *Crawl again*; the automatic crawl only runs for the site shown. Rigora crawls again when the last crawl is older than a day (without PageSpeed), or on *Crawl again*. The last report stays in Rigora's cache folder, on this computer only. Speed shows *Not measured* until you click.

## Tabs

- **Overview**: health (the mean SEO score of the indexable pages), pages, problems, AI search crawlers, Core Web Vitals; *Fix first* with the problems by impact; *Search performance* with Bing's clicks, impressions and top 10 queries (with an empty state for no key, and for a site not verified in Bing); *Sources* with what was read and what is not connected.
- **Pages**: every crawled page with its status (Indexable, Excluded with noindex, Redirected, Error) and SEO and GEO score. The detail shows the Google snippet, the title and description length, the SEO and GEO score, the focus keyword, every rule per group, the structured data and where the page lives.
- **Focus keyword**: what the page should be found on. Saved when you leave the field or press Enter, in `.rigora/config.json` under `findability.keywords` (per site and page path, at most 100 characters; empty removes it). With a keyword, two rules join Search engines: every word of it in the title, and in the meta description (case and accents ignored, a warning each). They count in the page's SEO score and the health, not on the Issues page.
- **Copy for your agent**: on every problem and every failing rule; sends the problem, the pages, the file and the keyword as a line for your agent (see [Tasks](../tasks.md)); the button then shows the state of the task. On a page it covers that page only. The crawl reads the live site, so a fix shows here after the deploy.
- **Technical**: crawled URLs, errors and warnings with the pages they hit, Core Web Vitals; problems per category, and the site checks that passed.
- **AI visibility**: which AI crawlers robots.txt allows (training crawlers are shown, never counted as a problem), llms.txt, structured data, the GEO score and the signals AI answers use, and the test questions below. A signal with a warning and a blocked AI search crawler have *Copy for your agent*, with the key of the same problem on Issues.

## Test questions (AI visibility)

What a customer would ask an AI assistant, asked to ChatGPT, Gemini, Perplexity and Claude with web search on, using your own API keys (decision 0031).

- **The questions**: at most 10 per site, at most 200 characters each, saved in `.rigora/config.json` under `findability.questions` (per site origin) and shared through Git. Add one with *Add test question*; select a row to edit or remove it.
- **The keys**: set per computer in Settings and kept in the OS keychain (`api:openai`, `api:gemini`, `api:perplexity`, `api:anthropic`). The screen reads them on *Test now* and hands them to the sidecar for that test only; they are never saved, logged or put in an error. A model without a key shows *Not set up* in its column and is skipped. Without any key the panel points to Settings.
- **Test now**: in the top bar while this tab is open, disabled without questions or keys. Every question goes to every model with a key, two requests at a time, each with a 60-second limit. It costs money on your provider accounts, so it only runs on this click: never on its own, never from MCP.
- **The monthly limit**: one question to one model is one request. Under the questions you see what a test costs and how many requests this computer used this calendar month, for all projects and sites together. The limit is yours to set under *Settings › Connections › Monthly limit* (200 by default, 0 turns tests off). A test that does not fit does not start at all. A request counts when the test starts, also when it fails. It counts requests and not money, because prices change; for a hard limit in money, keep little credit at the provider and leave automatic top-up off (decision 0077).
- **Models**: small, cheap ones with web search, with at most 8,000 tokens per answer (4,000 for Perplexity): `gpt-6-luna` (OpenAI Responses API, `web_search` tool), `gemini-3.5-flash-lite` (Gemini `generateContent` with Google Search grounding), `perplexity/sonar` (Perplexity Agent API, `web_search` tool), `claude-haiku-5-5` (Anthropic Messages API, `web_search_20260318`, at most 3 searches, low effort).
- **Per answer**: *Mentioned* when the answer names the site's host, or its brand (the first label of the registrable domain, `voorbeeld` for `docs.voorbeeld.nl`, only when it has 4 characters or more), as a whole word, case ignored; *Cited* when one of its sources is on the site's registrable domain (`www` and other subdomains included); *No* otherwise. Perplexity's sources count only when the answer refers to them as `[n]`. A Claude answer whose search turn paused shows *Answer interrupted* in its cell. The detail shows the other domains it cites (at most 5) and the answer itself (cut at 4,000 characters) under *View answer*. A failed request shows its short reason in that cell; the rest goes on. Gemini's sources are redirect links, so their domain is read from the source's title.
- **Copy for your agent**: when no model named the site or gave it as a source, the question's panel sends a task to make the site answer it: Claude finds the page that should answer the question (or adds one), puts the question as a heading with a direct answer below it, uses only facts from the project, adds an FAQ block with FAQPage JSON-LD and the page to llms.txt, and ends its report with other sites that should mention yours, starting with the domains the models cited. The question, those domains and the crawled pages go in as quoted data; the answers themselves do not. Test again after the deploy to see the effect (plan 0065).
- **The tile** *Mentioned in answers*: answers that name the site out of all answers of the last test, for the questions still in the list.

The last test of each site stays in Rigora's cache folder, on this computer only, and shows again without testing.

## Rules

| Group | Rule | Error | Warning |
|---|---|---|---|
| Search engines | Title | missing | under 30 or over 60 characters |
| | Meta description | missing | under 50 or over 155 characters |
| | H1 | not exactly one | |
| | Alt text | | an image without `alt` (`alt=""` is fine) |
| | Internal links | | fewer than 2 in the content, or fewer than 2 pages linking here |
| Technical | Status | not 200 | |
| | Canonical | points to another page | missing |
| | Sitemap | | page missing from sitemap.xml |
| | robots.txt | page blocked for Googlebot | |
| | Redirects | | a chain of 2 or more |
| | Mobile, HTTPS | | no viewport; `http://` resources on an https page |
| AI answers | Content | | no question headings, no lists, no numbers, no external sources |
| | Structured data | FAQPage missing on a FAQ page | no JSON-LD; Article without `dateModified`; article without author or date |
| Site | | no sitemap.xml; not on https | no robots.txt or no sitemap in it; http does not go to https; an AI search crawler blocked; Core Web Vitals not good; no Organization schema on the homepage; articles without Article schema; no llms.txt; indexable pages missing from llms.txt |

The content is read from `<main>`, else from the body without header, nav and footer. Scores follow the board: 100 minus 18 per error and 7 per warning; SEO over Search engines and Technical, GEO over AI answers. Pages with noindex, a redirect or an error get no score.

Every problem is one issue on the Issues page (source *findability*), with all pages it hits, for every site's current report. With more than one site the title starts with the host (`docs.voorbeeld.nl: Meta description missing`). The first site in the list keeps the issue keys it had alone, so what you ignored stays ignored when you add a site. The content heuristics (question headings, lists, numbers, external sources, structured data present), the internal-link counts and llms.txt (optional) stay on this screen and in MCP only.

## MCP

`rigora_findability({ site?, page?, fresh? })`: one line with health and GEO, one line per problem with its pages and file, then AI crawlers, llms.txt and speed, and one Bing line (clicks, impressions, the top 3 queries) when the keychain has the key. On Windows `rigora mcp` cannot read the keychain, so the Bing line says there is no key. With `page`, that page's rules and its focus keyword. When the site's questions were tested, one line with the last result (mentioned in X of Y answers, per model); the tool never runs a test. With several sites, one line per site comes first; `site` (a URL or host from the list) picks one, default the first. The list itself is set only in Rigora. On in the Build and Ship profiles.

## Not yet

- Google Search Console (clicks, queries, indexing): it needs OAuth with a client secret, and Rigora ships none (decision 0021b).
- AI citations from Bing (Copilot): only in the Bing Webmaster Tools website; Microsoft has announced an API, Rigora will read it once it exists.
- Test questions on a schedule, or with more than one run averaged (answers vary from run to run).
- Focus keywords, LCP per page, broken links to pages outside the crawl, several sites per project, a crawl schedule.
