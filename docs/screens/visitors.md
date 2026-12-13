# Bezoekers

Visitor numbers of the project's site, from your own [Rybbit](https://rybbit.com) (open source web analytics, on Rybbit Cloud or your own server). Rigora runs no analytics service and holds no keys of its own.

## The screen

- **Key figures** for the last 7, 30 or 90 days: visitors, pageviews, sessions, bounce rate and average visit duration, then visitors per day.
- **Bronnen**: the top 10 referrers; *Direct* is traffic without one.
- **Pagina's**: the top 10 pages.
- **Koppeling**: whether the Rybbit tracking script is in the code, the Rybbit address and site ID, *Open in Rybbit* (opens the dashboard in your browser), *Sleutel wijzigen* and *Ontkoppelen*.

## Connecting

Fill in the Rybbit address (`https://app.rybbit.io` or your own), the site ID and an API key (in Rybbit: Settings, Organization or Account, API keys). When the code already loads Rybbit's script, the address and site ID are filled in from it. Rigora first asks Rybbit for the numbers; only when Rybbit accepts the key is anything saved:

- address and site ID in `.rigora/config.json` under `visitors` (not secret);
- the API key in the OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux), never in a file or the local database.

The key is only sent to the address you typed, over https, and redirects are refused. Paths and referrers come from visitors, so they are shown cut to 80 characters. *Ontkoppelen* removes both.

## Empty state

Without a connection the screen says which analytics script the code has. Rigora looks in `package.json` and the layout, `_app` and `_document` files for Rybbit, Plausible, Umami, Google Analytics, Vercel Analytics, PostHog, Fathom and Matomo. Only Rybbit is read.

## Not yet

- *Ingebed* (the Rybbit dashboard inside Rigora with a saved login): *Open in Rybbit* opens it in the browser instead.
- The SEO column next to the pages: comes with Vindbaarheid.
- Numbers from Plausible, Umami and others.

## MCP

`rigora_visitors` gives the key figures in one line, then the top 5 pages and sources; `days` is 7, 30 or 90. When Rybbit is not connected it says which analytics script the code has. `rigora mcp` runs without the app, so it reads the key itself: on macOS with `security`, on Linux with `secret-tool`. macOS then asks for access: choose *Allow*, not *Always Allow*. *Always Allow* lets every program you run read the key through `security` without asking. On Windows it cannot read the key and answers without numbers.
