---
status: approved
step: ship
branch: feat/hosting
---

# Plan 0014: Hosting

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards. The staging wizard is plan 0015, moving between targets plan 0016.

## Goal

Project document 4.5, board Hosting: where each environment runs (production, staging, previews), whether its last deploy worked, and whether the project is ready for that target. What is missing becomes a task for the AI.

## Decision

Deploy state comes from **GitHub Deployments** (through `gh`, already used for pull requests and CI). Vercel, Netlify and AWS Amplify write every deploy there, with its state, address and log link. So there is no host token, no keychain code and no new dependency in this slice. Host APIs (Vercel, Coolify, Amplify) come when an action needs them: setting env variables (the wizard) and deploying a branch that has no Git integration. See `.rigora/memory/0015-hosting-from-github-deployments.md`.

## Data

- **Environments**: `environments` in `.rigora/config.json` (`kind` production, staging or preview; `target` vercel, amplify, vps, homeserver or other; `branch`, `url`). Without config they are found from the GitHub deployments (environment name, the bot that made them) and from files (`.vercel/`, `vercel.json`, `amplify.yml`).
- **Deploy**: the latest GitHub deployment per environment with its state, commit, time, address and log link, and the last five state changes as the log. Previews: how many commits got a preview deploy in the last 7 days.
- **Readiness** per environment:
  - Build: a `build` script.
  - Node version: `.nvmrc`, `.node-version` or `engines.node`.
  - Env variables: every `process.env.X` the code reads is listed in `.env.example` (values on the host cannot be seen without a host token).
  - Health route: `/api/health` (or `healthz`, `status`) exists, and answers 2xx on the environment's address.
  - Tunnel (homeserver only): the address points to a Cloudflare Tunnel or Tailscale Funnel.
- **Nieuw doel**: adds an environment to the config; **Verwijderen** removes it.

## MCP

`rigora_hosting({ environment? })`: one line per environment with target, branch, deploy state and open readiness points; with an environment, its readiness list and last log. Profiles Bouwen and Uitrollen.

## Screen

Board Hosting: environment cards with host, branch and state, *Nieuw doel*; readiness of the selected environment with *Maak taken voor Claude* (copies a prompt) and *Logs* (opens the host's log page); the last log. States: loading, empty (no environment found), error, no GitHub.

## Out of scope

- *Uitrollen* and *Uitrollen naar staging*: needs host APIs; deploys follow Git pushes for now.
- Database reachability: needs the read-only database user per environment (Database follow-up).
- Staging wizard (0015), Verhuizen (0016).

## Done when

- [x] Environments, deployments and readiness with tests
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/hosting.md`
- [x] Review (subagent): an address that does not parse is a readiness error instead of breaking the screen (and is refused when added), the probe uses only the deploy's own address and follows no redirects, production is asked for by name when previews fill the first page, `const { X } = process.env` is read, preprod is not production
