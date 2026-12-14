# Instellingen

Opened with the gear on the account card at the bottom of the sidebar; it works without an open project. A list on the left switches between two sections; the top bar says *Instellingen › Koppelingen* or *Instellingen › Over*.

- **Koppelingen** holds your own API keys for the services Rigora can use. Rigora has no keys of its own and runs no service in between: requests go from your computer straight to the service, on your own account.
- **Over** shows the app version, the licence (AGPL-3.0), the source code on GitHub and *Issue openen*, which opens a new issue there in your browser.

## Where the keys live

Per computer, not per project: in the OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux) under the service `rigora`, never in a file, `.rigora/config.json` or the local database. A stored key is never shown again; *Wijzigen* asks for a new one.

| Service | Used for | Keychain name | Costs |
|---|---|---|---|
| PageSpeed Insights | Core Web Vitals on Vindbaarheid, on your own quota | `api:pagespeed` | free |
| Bing Webmaster Tools | clicks, impressions and queries from Bing on Vindbaarheid | `api:bing` | free |
| ChatGPT (OpenAI) | AI test questions | `api:openai` | paid per question |
| Gemini (Google) | AI test questions | `api:gemini` | free tier, then paid |
| Perplexity | AI test questions | `api:perplexity` | paid per question |
| Claude (Anthropic) | AI test questions | `api:anthropic` | paid per question |

## Setting a key

*Instellen* opens the steps for that service, a button that opens its console in your browser, and a field for the key. *Testen en opslaan* first sends one cheap request with the key; only when the service accepts it is the key stored. Otherwise the dialog says why in one line (refused, no credit, too many requests, not reachable).

| Service | Test request |
|---|---|
| PageSpeed Insights | one run for `https://example.com/` (takes up to a minute) |
| Bing Webmaster Tools | `GetUserSites` |
| OpenAI | list the models |
| Gemini | list the models |
| Perplexity | one Agent API answer of one token with `perplexity/sonar` (a fraction of a cent) |
| Anthropic | list the models |

*Verwijderen* removes the key from the keychain.

## States

- Loading: the rows as a skeleton while the keychain is read.
- Error: the keychain cannot be read, with *Opnieuw*.
- Each row says *Ingesteld* or *Niet ingesteld*.

## MCP

There is no MCP tool for keys: they are set only by you, in the app. `rigora mcp` reads them itself (on macOS with `security`, on Linux with `secret-tool`; on Windows it cannot and works without them). `rigora_findability` with `fresh` uses the PageSpeed key when set.
