# Issues

One place for everything in the project that needs attention. Other screens show no banners; they mark the spot, and the finding is listed here.

## The screen

- **Top bar**: the number of open errors and warnings, a switch between *Open* and *Genegeerd*, *Pakketten bijwerken* and *Fouten naar Claude*. A button that is off says why when you point at it.
- **Fouten** and **Waarschuwingen**: per issue its title, where it is (file or branch) and how long ago, when known, a link to the screen it belongs to, and *Negeren*.
- **Genegeerd**: ignored issues, each with *Terugzetten*.

Known leaks of one package are one row: `undici 7.24.5 · 29 lekken`, with the version it needs at least (or that not every leak has a fix). A leak fixed in several release lines can ask for a newer one. *Lekken* shows them. The row has no *Naar Claude* of its own, because packages share a lockfile; *Pakketten bijwerken* sends them together. *Negeren* ignores the leaks of that moment, so a new leak in the same package shows again. Beveiliging lists every leak by itself, so its number is higher.

The sidebar shows the number of open issues, red when one of them is an error.

## One issue model

Every finding has the same shape, so this page, the sidebar counts and the MCP server show it the same way.

| Field | Values |
|---|---|
| Source | `git`, `index`, `domain`, `scanner`, `findability`, `memory` (a decision that still says `[NOG INVULLEN]`), `payload` |
| Severity | error or warning |
| Place | a file and line, a branch, a URL |
| Area | the screen it belongs to |
| Key | source + rule + place, so the same finding is never listed twice and an ignore survives a new scan |

## Rules so far

| Rule | Severity |
|---|---|
| CI failed on a branch (Git en omgevingen) | error |
| A component is a probable copy of one that is used more (Componenten) | warning |

## Payload

Rigora reads the Payload config and every collection or global typed as `CollectionConfig` or `GlobalConfig` (the same ones the Database screen shows) on every refresh of this page. Only the code: no network, no login. Each issue links to Database, and *Naar Claude* sends the fix with it.

| Rule | Severity |
|---|---|
| `access.update` or `access.delete` (of a global: `update`) is a function that always returns `true`: `() => true`, `({ req }) => true`, `function () { return true }`, or a name for one in the same file. Anyone can change or remove data through the API | error |
| Only `access.create` always returns `true`. Sometimes meant (a form for visitors); otherwise anyone can add records. Its own key, so ignoring it never hides a later open `update` or `delete` | warning |
| `secret` in `buildConfig` is a fixed text, or falls back to one (`process.env.PAYLOAD_SECRET \|\| "dev"`). An empty fallback, as in Payload's templates, is fine | error |
| An upload collection has no `alt` field (also with no fields at all), or one without `required: true`. Not when its `mimeTypes` hold no images, or when `fields` comes from a spread or a constant | warning |
| A collection with an open `read`, a `slug` field (or `slugField()`) and rich text, but no `versions.drafts`: every save is live at once | warning |

The fixes for alt text and drafts change the schema of a table that has rows, so they tell Claude to write a migration for the existing rows first (an alt text; `_status: 'published'`), to try it on a local database, and never to accept a push or migration that empties a table. The secret's fix says that a new secret logs everyone out and voids stored API keys.

`read: () => true` alone is normal for public content and is not an issue. A function imported from another file (`anyone` of the Payload templates) is not followed yet. Not checked: `db` push mode (Payload pushes only outside production) and `cors` / `csrf` (whether they are a risk depends on serverURL and cookies, which the code alone does not tell).

## Bouwlog

A *CI mislukt* issue has *Log*: it reads the latest failed run of that branch through the GitHub CLI (`gh`) and shows the lines around the error under the issue, for example the failing test or type error. *Volledige log* opens the run on GitHub. A run that stopped without a failed step (cancelled or too slow) says so. The log is read on the click and not stored. *Naar Claude* on such an issue tells Claude to read the same log with `rigora_git`.

## Bij Claude

*Naar Claude* on an issue (or *Fouten naar Claude* for all errors) adds a task, and Rigora starts Claude Code for it. The prompt is on your clipboard too, for when Claude Code is not installed. The issue then shows *In wachtrij* until Claude starts, then *Claude bezig*. *Fouten naar Claude* sends at most 20 issues per task; click again for the next batch. *Pakketten bijwerken* sends all packages with known leaks as one task, and waits while such a task or its pull request is open. *Bij Claude* at the top lists every task with its state; *Stoppen* while it waits or runs, *Opnieuw* and *Weghalen* when it failed (also *Opnieuw* on the issue itself), what is still open and *Opnieuw controleren* when it is your turn (*Jij bent aan zet*), the PR when it is done, *Voor de deploy* when a person has to do something first (a merged task stays for those points until *Weghalen*, and leaves by itself without them), and *Verder in Claude Code* to take the work over. *Log* shows what Claude says and does in a task Rigora started, live while it runs. A run that stops because the Claude Code login expired waits again and starts after Inloggen. When a task ends, Git en omgevingen reads the branches again, so its branch and PR show. See [Taken bij Claude](../tasks.md).

## Ignored issues

Ignoring writes the key to `.rigora/ignored.json` in your project. Commit that file and everyone on the project sees the same list. An ignore stays when the finding goes away, so it stays ignored if it comes back.

## For AI tools

`rigora_list_issues` gives the counts and one line per open issue: severity, title, place and the screen; a package with leaks is one line, with the version that fixes them. A Payload issue has its fix on the line below: in full when one issue is listed, else cut at 120 characters. `severity` narrows to errors or warnings; `ignored: true` lists the ignored ones.
