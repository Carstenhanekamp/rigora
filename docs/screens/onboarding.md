# Onboarding

The first start of Rigora, when there is no recent project yet. Four steps; *Skip* in the top bar skips the rest and goes to the Overview. Finished or skipped, it does not come back (stored in the app's own storage, not in a project). *Add project…* in the project switcher opens it again at step 2.

## Steps

1. **Start**: *Local*, everything stays on this computer. *Self-hosted* and *Cloud* are shown as *Soon*: the server in `apps/server` exists, but the app cannot sync with it yet (decision 0061); *Cloud* only names the coming hosted option and has no link or sign-in (decision 0098).
2. **Project**:
   - *Open folder*: pick the folder of your web app. It opens right away; a box shows what was found (name and number of files, Next.js, Payload). When the folder itself is no app but has one in a subfolder (`site`, `apps/web`, at most two folders deep), Rigora opens that subfolder; with more than one it asks which. This goes for every way to open a project. A monorepo (`workspaces` or `pnpm-workspace.yaml`) opens at its root.
   - *Clone repository*: a URL (`https://…`, `git@host:owner/repo.git`, `ssh://…`, or short `github.com/owner/repo`) and the folder to clone into. Rigora makes a subfolder named after the repository and opens it. *Next* works once the project is open.
3. **AI tools**: *Connect* puts Rigora's MCP server into Claude Code, Codex or Cursor, the same as on the MCP page. The profile (*Design*, *Build*, *Ship*) sets which tools they get.
4. **Index**: Rigora reads the project once; the steps fill in with the number of routes, components and collections when it is done. Then *Install and scan* looks for leaked keys, unsafe code and packages with known leaks: it installs the free scanners that are missing and runs them, and nothing happens without that click. *Go to overview* works at any time; both go on in the background.

## Cloning and access

Cloning uses the Git access already on this computer: your SSH key, or the credential helper (for example `gh auth setup-git`). Rigora never asks for a password and never accepts an unknown SSH host on its own (decision 0062). When cloning fails, the step says why:

| Message | What to do |
|---|---|
| No access to this repository | Check the URL; make sure `git clone <url>` works in your terminal. |
| This server is not yet known on this computer | Clone once in your terminal and accept the host key. |
| The server is not reachable | Check the URL and your connection. |
| The folder … already exists and is not empty | Pick another folder, or open the existing one with *Open folder*. |

Deploy keys, access tokens, the GitHub app and starting from a recipe are not built yet.
