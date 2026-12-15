# Hosting

Where each environment of the project runs (production, staging, previews), whether its last deploy worked, and whether the project is ready for that host.

## The screen

- **Environment cards**: host, branch and commit, with the state: *Live*, *Mislukt*, *Bezig*, the number of open readiness points, or *Geen uitrol*. Previews show how many commits got a preview deploy in the last 7 days.
- **Nieuw doel**: adds an environment (Productie, Staging or Previews) on Vercel, AWS Amplify, a VPS or a homeserver, with its branch and address. It is saved in `.rigora/config.json` under `environments` and replaces the one Rigora found for that kind. *Wijzigen* opens the same form for the selected environment (for example to move production from Vercel to a homeserver); a deploy GitHub knows on another host is then no longer shown. *Verwijderen* removes one you added.
- **Klaar om uit te rollen?**: the readiness of the selected environment:

| Check | In order when |
|---|---|
| Build-commando | `package.json` has a `build` script |
| Node-versie | `.nvmrc`, `.node-version` or `engines.node` names one |
| Env-variabelen | every `process.env.X` the code reads is listed in `.env.example` |
| Health-check-route | `/api/health` (or `healthz`, `status`) exists and answers 2xx on the environment's address |
| Tunnel naar buiten | homeserver only: the address points to a Cloudflare Tunnel or Tailscale Funnel |

- **Maak taken voor Claude** copies a prompt with what is missing. **Logs** opens the host's log page for the last deploy.
- **Laatste uitrol**: commit, time, address and the last state changes of the deploy.

## Staging instellen

*Staging instellen* in the top bar opens a wizard. Nothing changes until you click *Instellen*. It then does four steps and shows how each went:

1. **Branch**: creates the branch (default `staging`) on GitHub from the latest commit of the main branch. Your working tree is not touched. If the branch exists, this step is skipped.
2. **Hostingdoel**: saves the staging environment (host and address), as *Nieuw doel* does.
3. **Omgeving**: splits the names in `.env.example` into variables to copy from production, secrets that get a new value for staging, and the database, which should be a separate one. Secrets are never copied; a name Rigora does not recognise counts as a secret. Rigora cannot set them on the host yet, so this step stays on your list; *Kopieer lijst* copies it.
4. **Bescherming**: protects the main branch through GitHub. Changes only come in through a pull request, the checks that ran on the last pull request must be green, force pushes and deleting are blocked, and this holds for admins too (so also for an AI tool that uses your GitHub login). One approving review is optional. When main is already protected the box starts off; ticking it replaces that protection. For private repositories on a free plan GitHub refuses this, and the wizard shows GitHub's reason.

## Uitrollen naar staging

*Uitrollen naar staging* in the top bar appears once there is a staging environment with a branch. Pick a branch (the current one is chosen); Rigora merges it into the staging branch on GitHub, and the host deploys that push. If the staging branch already has it, nothing changes. When the branch conflicts with staging, nothing is merged and the dialog says so: let Claude solve it in a pull request.

## Where it comes from

- Deploys: **GitHub Deployments**, read with the GitHub CLI (`gh`). Vercel, Netlify and AWS Amplify write every deploy there when they are connected to the repository. Rigora needs no host token for this.
- Without settings, environments are found from those deploys and from `.vercel/`, `vercel.json` or `amplify.yml`.
- Readiness: the project's own files, and one request to the health route on the environment's address.

## Not yet

- *Uitrollen naar productie*: production follows the main branch, through a pull request. A deploy without Git needs the host's API.
- Env variables on the host itself, and whether the database is reachable: need a host token and a read-only database user.
- Moving between hosts comes next.

## MCP

`rigora_hosting` gives one line per environment; with `environment` (`production`, `staging`, `preview`) its readiness list and last deploy log.
