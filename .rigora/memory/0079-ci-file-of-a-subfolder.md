---
status: accepted
date: 2026-12-16
---

# 0079: The CI file of a project in a subfolder goes in the top of its repository

**Decision.** A project in `site/` of its repository gets `.github/workflows/rigora-site.yml` in the top folder, with `working-directory: site` for its commands. A project at the top keeps `rigora.yml`. This is the one file Rigora writes outside the project's folder: only on *Opslaan*, with the path shown, inside the same repository, and never through a link.

**Why.** GitHub reads workflows only there; the file in `site/.github` never ran while Rigora called it in sync. A name per folder, because two apps in one repository would otherwise overwrite each other's file.

**Alternatives.** One file with a job per app: Rigora has one project open and would have to keep the other jobs intact. Running only when the subfolder changed (`paths`): a required check that does not run blocks the pull request.
