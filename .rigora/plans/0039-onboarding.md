---
status: approved
step: done
branch: feat/onboarding
---

# Plan 0039: First-run onboarding

Self-approved under the maintainer's autonomous run (boards Onboarding 1–4). Decisions 0061 and 0062.

## Goal

A first start without any project walks the user through four steps (Start, Project, AI-tools, Indexeren) and ends on the Overzicht with an indexed project and a connected AI tool.

## Steps

1. Clone helper (`packages/adapters/src/git.ts`): `repoUrl` checks and normalises what the user typed (https, ssh, `git@host:path`, `github.com/owner/repo`), `repoName` gives the folder name, `cloneRepo(url, parent)` runs `git clone` into `parent/<name>` with the user's own git access and no prompts (`GIT_TERMINAL_PROMPT=0`, ssh BatchMode). Errors become a clear Dutch line: no access, unknown SSH host, folder exists, server not reachable.
2. Sidecar: `project.clone { url, parent }` returns the new folder; the app then opens it with the normal `project.open`.
3. Screen `Onboarding.tsx`, full window like the boards, with the stepper:
   - Start: *Lokaal* only. *Zelf gehost* is shown disabled with *Binnenkort* (decision 0061). *Cloud* is not shown.
   - Project: *Map openen* (the dialog plugin and the app's `openProject`) or *Repository clonen* (URL, folder via the dialog). A box shows what was found once the project is open (stack, files, Git).
   - AI-tools: the client list with *Verbinden* and the profile switch, through a `useMcp` hook shared with the MCP page.
   - Indexeren: the app's index status (`index.changed`): reading, then the counts; *Naar het overzicht*.
   - *Overslaan* in the top bar on every step.
4. App: shows the onboarding when there are no recent projects and it was never finished or skipped (`rigora.onboarded` in localStorage). *Project toevoegen…* in the project switcher opens it at step 2.
5. Tests for `repoUrl`, `repoName`, `cloneRepo` (a local bare repository as origin; a missing one maps to "no access"; an existing folder). Docs: `docs/screens/onboarding.md`.

## MCP

No new tool: onboarding is a UI flow. AI tools read the project through the existing tools once it is open.

## Done when

A fresh app data folder starts in the onboarding; cloning a repository or opening a folder leads to an indexed project on the Overzicht; skipping goes to the empty Overzicht and the onboarding does not come back.

## Out of scope

Zelf gehost and Cloud (0061), deploy keys, tokens, the GitHub app, recipes, a custom project name and the client field (0062).
