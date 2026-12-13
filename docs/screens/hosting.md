# Hosting

Where each environment of the project runs (production, staging, previews), whether its last deploy worked, and whether the project is ready for that host.

## The screen

- **Environment cards**: host, branch and commit, with the state: *Live*, *Mislukt*, *Bezig*, the number of open readiness points, or *Geen uitrol*. Previews show how many commits got a preview deploy in the last 7 days.
- **Nieuw doel**: adds an environment (Productie, Staging or Previews) on Vercel, AWS Amplify, a VPS or a homeserver, with its branch and address. It is saved in `.rigora/config.json` under `environments`. *Verwijderen* removes one you added.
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

## Where it comes from

- Deploys: **GitHub Deployments**, read with the GitHub CLI (`gh`). Vercel, Netlify and AWS Amplify write every deploy there when they are connected to the repository. Rigora needs no host token for this.
- Without settings, environments are found from those deploys and from `.vercel/`, `vercel.json` or `amplify.yml`.
- Readiness: the project's own files, and one request to the health route on the environment's address.

## Not yet

- *Uitrollen*: deploys follow your Git pushes for now; a deploy button needs the host's API.
- Env variables on the host itself, and whether the database is reachable: need a host token and a read-only database user.
- The staging wizard and moving between hosts come next.

## MCP

`rigora_hosting` gives one line per environment; with `environment` (`production`, `staging`, `preview`) its readiness list and last deploy log.
