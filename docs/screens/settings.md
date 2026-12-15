# Instellingen

Opened with the gear on the account card at the bottom of the sidebar; it works without an open project. A list on the left switches between the sections; the top bar says *Instellingen › <section>*.

- **Koppelingen** holds your own API keys for the services Rigora can use. Rigora has no keys of its own and runs no service in between: requests go from your computer straight to the service, on your own account.
- **Meldingen** chooses what the computer tells you about; see [Meldingen](#meldingen) below.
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

## Meldingen

Notifications of the operating system (macOS Notification Center, Windows, the Linux desktop), shown while Rigora is open. They are worked out on this computer and nothing is sent anywhere. E-mail is not in this app.

*Meld het als*:

| Switch | When | How Rigora notices |
|---|---|---|
| Een build mislukt | the CI of a branch turns *failed* (a new failing head, or it passed before) | while a project is open, GitHub through `gh` every 5 minutes; the first look after opening is the baseline, so old failures are not repeated |
| Claude klaar is met een taak | a task Rigora started with *Naar Claude* ends in *Klaar voor review*, *Klaar* or *Mislukt* | when the Claude Code run exits; no polling |
| Er een beveiligingsissue met ernst hoog is | a scan finds a new finding of severity high or critical that is not ignored | compared with the findings before the scan |
| Een domein of certificaat bijna verloopt | the Domeinen warning: registration within 30 days, certificate within 14 (most certificates renew themselves at 30) | the cached check, read hourly and refreshed once a day; each expiry date is told once |

*Waar*: **Meldingen van de computer** is off until you switch it on; on macOS and Windows the system decides per app whether they show: if nothing arrives, allow Rigora under notifications in the system settings. On Linux a notification service must run. The build and domain checks only run while their switch and this one are on.

The switches are kept per computer (in the app's local storage). *Melding bij problemen* on Domeinen is the same domain switch.

Not covered: tasks a client you started yourself reports (you are watching it), scans the MCP server runs, and clicking a notification to open the screen (the desktop plugin has no click callback).
