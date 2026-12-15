---
status: approved
step: done
branch: feat/staging-wizard
---

# Plan 0015: Staging wizard

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards. Builds on Hosting (plan 0014).

## Goal

Project document 4.2, board StagingWizard: one wizard that sets up staging next to production. A `staging` branch, a host target, a separate database and its own secrets, and `main` protected so that only green pull requests get in.

## Steps (after *Instellen*, which is the user's click)

1. **Branch**: create `staging` on GitHub from the default branch's latest commit (GitHub API, so the working tree is not touched). Skipped when it exists.
2. **Hostingdoel**: write the staging environment (target, branch, address) to `.rigora/config.json`, as *Nieuw doel* on Hosting does.
3. **Omgeving**: the names from `.env.example` split into plain variables (copy from production), secrets (make new ones; never copied by default) and database (a separate staging database). Rigora cannot set them on the host without its API, so this step is a checklist with *Kopieer lijst*.
4. **Bescherming**: branch protection on the default branch through the GitHub API, with the rules visible before the click:
   - changes only through a pull request
   - the checks that ran on the last pull request must be green, and the branch must be up to date
   - no force pushes, no deleting
   - also for admins (a solo owner, and an AI using their login, are admins)
   - optionally one approving review
   
   When the branch is already protected the box starts off; ticking it replaces that protection.

Each step shows done, skipped, to do by hand, or failed with GitHub's reason (for example: branch protection needs GitHub Pro for a private repo).

## Data and API

- `staging.plan`: default branch and commit, whether `staging` exists, the check names on the default branch, current protection, and the grouped env names.
- `staging.apply({ branch, target, url?, protect, review })`: runs the steps one by one and returns their result.

## Out of scope

- Setting env variables and creating the database on the host (needs host APIs and tokens in the keychain).
- An MCP tool: Hosting's `rigora_hosting` shows the staging environment; the wizard is a one-time click.
- Undo.

## Done when

- [x] Plan and apply with tests (fake `gh`)
- [x] Wizard dialog over Hosting with progress and errors
- [x] Docs in `docs/screens/hosting.md`
- [x] Review (subagent): protection also binds admins, unknown env names count as secrets, address checked before anything changes on GitHub, `protected` read from the branch (no admin rights needed) and the box starts off when protected, required checks from the last pull request instead of main, brace check names left out, close button when the plan fails, overlay token
