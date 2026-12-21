# Hosting

Where each environment of the project runs (production, staging, previews), whether its last deploy worked, and whether the project is ready for that host.

## The screen

- **Environment cards**: host, branch and commit, with the state: *Live*, *Failed*, *Running*, the number of open readiness points, or *No deploy*. Previews show how many commits got a preview deploy in the last 7 days.
- **New target**: adds an environment (Production, Staging or Previews) on Vercel, AWS Amplify, a VPS or a homeserver, with its branch and address. It is saved in `.rigora/config.json` under `environments` and replaces the one Rigora found for that kind. *Edit* opens the same form for the selected environment (for example to move production from Vercel to a homeserver); a deploy GitHub knows on another host is then no longer shown. *Delete* removes one you added.
- **Ready to deploy?**: the readiness of the selected environment:

| Check | In order when |
|---|---|
| Build command | `package.json` has a `build` script |
| Node version | `.nvmrc`, `.node-version` or `engines.node` names one |
| Env variables | every `process.env.X` the code reads is listed in `.env.example` |
| Health check route | `/api/health` (or `healthz`, `status`) exists and answers 2xx on the environment's address |
| Public tunnel | homeserver only: the address points to a Cloudflare Tunnel or Tailscale Funnel |

- **Copy for your agent** sends what is missing as a line for your agent and then shows its state (see [Tasks](../tasks.md)). **Logs** opens the host's log page for the last deploy.
- **Last deploy**: commit, time, address and the last state changes of the deploy.

## Set up staging

*Set up staging* in the top bar opens a wizard. Nothing changes until you click *Set up*. It then does four steps and shows how each went:

1. **Branch**: creates the branch (default `staging`) on GitHub from the latest commit of the main branch. Your working tree is not touched. If the branch exists, this step is skipped.
2. **Hosting target**: saves the staging environment (host and address), as *New target* does.
3. **Environment**: splits the names in `.env.example` into variables to copy from production, secrets that get a new value for staging, and the database, which should be a separate one. Secrets are never copied; a name Rigora does not recognise counts as a secret. Rigora cannot set them on the host yet, so this step stays on your list; *Copy list* copies it.
4. **Protection**: protects the main branch through GitHub. Changes only come in through a pull request, the checks that ran on the last pull request must be green, force pushes and deleting are blocked, and this holds for admins too (so also for an AI tool that uses your GitHub login). One approving review is optional. When main is already protected the box starts off; ticking it replaces that protection. For private repositories on a free plan GitHub refuses this, and the wizard shows GitHub's reason.

## Deploy to staging

*Deploy to staging* in the top bar appears once there is a staging environment with a branch. Pick a branch (the current one is chosen); Rigora merges it into the staging branch on GitHub, and the host deploys that push. If the staging branch already has it, nothing changes. When the branch conflicts with staging, nothing is merged and the dialog says so: let Claude solve it in a pull request.

## Move

The *Move* card moves production to another host, as a checklist. Pick the new target (Vercel, AWS Amplify, VPS or homeserver, not the current one) and its address (https, or http for a bare IP; no user or password), then *Start move*. The move is saved in `.rigora/config.json` under `hosting.move`. Rigora never moves data and never changes DNS; you and Claude do the work, Rigora keeps track.

| Step | Done when | Action |
|---|---|---|
| Readiness check on the new target | the readiness checks above pass on the new address | *Copy for your agent* with what is missing |
| Deploy in parallel and test | you click *Done*, or GitHub shows a successful deploy on the new host since the start | *Copy for your agent*: make the project deploy to the new target next to the old one |
| Move the database and uploads | you click *Done* | *Copy for your agent*: a runbook for export, import and copying uploads; Claude does not run it on production |
| Switch DNS | you click *Done* | Shows per domain (from Domains, else production's address) what it points to now and what it should point to: an A or AAAA record for an IP address, ALIAS/ANAME for an apex on a host name, else a CNAME. Old A or AAAA records that would still reach the old host are listed to remove. Change it at your DNS provider. |
| Turn off the old target | you click *Done* | Turn the old host off yourself |

A step is running while its Claude task runs. *Reopen* undoes a *Done*. *Finish move* appears usable once all five are done: the new target becomes production, keeping production's branch and address (the move's address is often temporary), and the move is cleared. *Stop move* asks once more, then clears the move; nothing else changes.

## Where it comes from

- Deploys: **GitHub Deployments**, read with the GitHub CLI (`gh`). Vercel, Netlify and AWS Amplify write every deploy there when they are connected to the repository. Rigora needs no host token for this.
- Without settings, environments are found from those deploys and from `.vercel/`, `vercel.json` or `amplify.yml`.
- Readiness: the project's own files, and one request to the health route on the environment's address.

## Not yet

- *Deploy to production*: production follows the main branch, through a pull request. A deploy without Git needs the host's API.
- Env variables on the host itself, and whether the database is reachable: need a host token and a read-only database user.
- Host-specific DNS values (for example Vercel's own records) in the DNS step.

## MCP

`rigora_hosting` gives one line per environment, plus one line for a running move (`Move: Vercel → VPS, step 2 of 5 (…)`); with `environment` (`production`, `staging`, `preview`) its readiness list and last deploy log.
