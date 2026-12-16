# Onboarding

The first start of Rigora, when there is no recent project yet. Four steps; *Overslaan* in the top bar skips the rest and goes to the Overzicht. Finished or skipped, it does not come back (stored in the app's own storage, not in a project). *Project toevoegen…* in the project switcher opens it again at step 2.

## Steps

1. **Start**: *Lokaal*, everything stays on this computer. *Zelf gehost* is shown as *Binnenkort*: the server in `apps/server` exists, but the app cannot sync with it yet (decision 0061).
2. **Project**:
   - *Map openen*: pick the folder of your web app. It opens right away; a box shows what was found (name and number of files, Next.js, Payload). When the folder itself is no app but has one in a subfolder (`site`, `apps/web`, at most two folders deep), Rigora opens that subfolder; with more than one it asks which. This goes for every way to open a project. A monorepo (`workspaces` or `pnpm-workspace.yaml`) opens at its root.
   - *Repository clonen*: a URL (`https://…`, `git@host:owner/repo.git`, `ssh://…`, or short `github.com/owner/repo`) and the folder to clone into. Rigora makes a subfolder named after the repository and opens it. *Verder* works once the project is open.
3. **AI-tools**: *Verbinden* puts Rigora's MCP server into Claude Code, Codex or Cursor, the same as on the MCP page. The profile (*Ontwerpen*, *Bouwen*, *Uitrollen*) sets which tools they get.
4. **Indexeren**: Rigora reads the project once; the steps fill in with the number of routes, components and collections when it is done. *Naar het overzicht* works at any time; indexing goes on in the background.

## Cloning and access

Cloning uses the Git access already on this computer: your SSH key, or the credential helper (for example `gh auth setup-git`). Rigora never asks for a password and never accepts an unknown SSH host on its own (decision 0062). When cloning fails, the step says why:

| Message | What to do |
|---|---|
| Geen toegang tot deze repository | Check the URL; make sure `git clone <url>` works in your terminal. |
| Deze server is nog onbekend | Clone once in your terminal and accept the host key. |
| De server is niet bereikbaar | Check the URL and your connection. |
| De map … bestaat al | Pick another folder, or open the existing one with *Map openen*. |

Deploy keys, access tokens, the GitHub app and starting from a recipe are not built yet.
