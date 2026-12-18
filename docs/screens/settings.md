# Settings

Opened with the gear on the account card at the bottom of the sidebar, or with ⌘, (Ctrl+, on Windows and Linux); it works without an open project. A list on the left switches between the sections; the top bar says *Settings › Connections* and so on. It opens on Connections, because Findability and the AI test questions send you there to set a key.

- **General**: *Projects folder* is the folder *Open project* starts in. *Open last project at start* (on by default) reopens the last project when the app starts.
- **Appearance**: *Theme* Light, Dark or System (follows the OS, also while the app runs). *Reduce motion* follows the OS setting until you flip it; when on, animations and transitions are turned off.
- **AI tools**: *Send to Claude* sets the *Model* (Opus, Sonnet, Haiku or Fable, always the newest version) and *Effort* (Claude Code's effort, Low to Max) for the tasks Rigora starts; Opus and High by default. *Second review* (on) lets a second Claude read the work before the pull request is ready. *Continue in Claude Code* chooses where that button goes: Claude app, Terminal or Copy only. A change counts from the next task. See [Claude tasks](../tasks.md). *Default profile* is the MCP profile (Design, Build, Ship) for a project that has none yet. When you click *Connect* for an AI tool on *MCP and AI tools* and the project has no profile yet, Rigora writes the default to the project's `.rigora/config.json`. Opening a project writes nothing; a project with its own profile is never changed. Connecting Claude Code, Codex and Cursor happens per project on *MCP and AI tools*; the button goes there.
- **Connections** holds your own API keys for the services Rigora can use. Rigora has no keys of its own and runs no service in between: requests go from your computer straight to the service, on your own account. *Monthly limit* is the most AI test requests per calendar month on this computer (200 by default), with how many are used.
- **Notifications** chooses what the computer tells you about; see [Notifications](#notifications) below.
- **Keyboard shortcuts** lists the shortcuts below.
- **About** shows the app version, the licence (AGPL-3.0), the source code on GitHub and *Open an issue*, which opens a new issue there in your browser.

General, Appearance and AI tools are stored per computer in the app's own storage (`rigora.settings`), not in a project. Not here yet: Account and Server and team (not in this repository), Updates, open at login and running in the background (no updater, autostart or tray plugin yet), Language (English only), Density, and a maximum number of MCP tools (the server only advises one).

## Shortcuts

⌘ on macOS, Ctrl on Windows and Linux. They work on every screen.

| Keys | Does |
|---|---|
| ⌘K | Search: screens, recent projects, and the open project's routes, components and open issues. Also the *Search* field in the sidebar. |
| ⌘P | Switch project: the same search over recent projects, plus *Open project…* |
| ⌘⇧C | Send to Claude: presses the *Send to Claude* button in the current screen's top bar, or *Copy prompt* on Components and Structure |
| ⌘, | Settings |

On macOS these keys belong to the menu bar, which has a few more (⌘N, ⌘O, ⌘E, ⌘1 to ⌘4, ⌘⇧I, ⌘/): see [the menu bar](../menu.md).

In the search, arrows move through the results, Enter opens one; Escape clears the search, and a second Escape closes it. A route opens on Structure; a component opens on Structure on a page that uses it (or on Components when no page does); an issue opens Issues. The search uses only what the app already loaded, so a route shows up once a component is used on it.

## Where the keys live

Per computer, not per project: in the OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux) under the service `rigora`, never in a file, `.rigora/config.json` or the local database. A stored key is never shown again; *Change* asks for a new one.

| Service | Used for | Keychain name | Costs |
|---|---|---|---|
| PageSpeed Insights | Core Web Vitals on Findability, on your own quota | `api:pagespeed` | free |
| Bing Webmaster Tools | clicks, impressions and queries from Bing on Findability | `api:bing` | free |
| ChatGPT (OpenAI) | AI test questions | `api:openai` | paid per question |
| Gemini (Google) | AI test questions | `api:gemini` | free tier, then paid |
| Perplexity | AI test questions | `api:perplexity` | paid per question |
| Claude (Anthropic) | AI test questions | `api:anthropic` | paid per question |

## Setting a key

*Set up* opens the steps for that service, a button that opens its console in your browser, and a field for the key. *Test and save* first sends one cheap request with the key; only when the service accepts it is the key stored. Otherwise the dialog says why in one line (refused, no credit, too many requests, not reachable).

| Service | Test request |
|---|---|
| PageSpeed Insights | one run for `https://example.com/` (takes up to a minute) |
| Bing Webmaster Tools | `GetUserSites` |
| OpenAI | list the models |
| Gemini | list the models |
| Perplexity | one Agent API answer of one token with `perplexity/sonar` (a fraction of a cent) |
| Anthropic | list the models |

*Delete* removes the key from the keychain.

## States

- Loading: the rows as a skeleton while the keychain is read.
- Error: the keychain cannot be read, with *Try again*.
- Each row says *Set* or *Not set*.

## MCP

There is no MCP tool for keys: they are set only by you, in the app. `rigora mcp` reads them itself (on macOS with `security`, on Linux with `secret-tool`; on Windows it cannot and works without them). `rigora_findability` with `fresh` uses the PageSpeed key when set.

## Notifications

Notifications of the operating system (macOS Notification Center, Windows, the Linux desktop), shown while Rigora is open. They are worked out on this computer and nothing is sent anywhere. E-mail is not in this app.

*Notify me when*:

| Switch | When | How Rigora notices |
|---|---|---|
| A build fails | the CI of a branch turns *failed* (a new failing head, or it passed before) | while a project is open, GitHub through `gh` every 5 minutes; the first look after opening is the baseline, so old failures are not repeated |
| Claude finishes a task | a task Rigora started with *Send to Claude* ends in *Ready for review*, *Done*, *Your turn* or *Failed* | when Rigora has checked it; no polling |
| There is a high-severity security issue | a scan finds a new finding of severity high or critical that is not ignored | compared with the findings before the scan |
| A domain or certificate is about to expire | the Domains warning: registration within 30 days, certificate within 14 (most certificates renew themselves at 30) | the cached check, read hourly and refreshed once a day; each expiry date is told once |

*Where*: **Computer notifications** is off until you switch it on; on macOS and Windows the system decides per app whether they show: if nothing arrives, allow Rigora under notifications in the system settings. On Linux a notification service must run. The build and domain checks only run while their switch and this one are on.

The switches are kept per computer (in the app's local storage). *Notify me of problems* on Domains is the same domain switch.

Not covered: tasks a client you started yourself reports (you are watching it), scans the MCP server runs, and clicking a notification to open the screen (the desktop plugin has no click callback).
