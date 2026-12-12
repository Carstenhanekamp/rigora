# GitHub setup (one time)

Do these steps once when the repository is created. They make the guard rules hard to bypass.

## 1. Two repositories

- `rigora` (public): this repository.
- `rigora-cloud` (private): website, payments, accounts, cloud infrastructure. Create it empty for now, so it is clear where that work goes.

An organisation (for example `rigora-dev`) keeps both together and makes it easy to add people later.

## 2. Protect main

Settings → Rules → Rulesets → New branch ruleset, target `main`:

- Require a pull request before merging
- Require status checks to pass: `repo guard` and `secret scan`
- Block force pushes
- Optional for now, required once others join: require review from Code Owners (first replace `OWNER` in `.github/CODEOWNERS` with your username)

## 3. Secret protection

Settings → Advanced Security (free for public repositories):

- Secret scanning: on
- Push protection: on. GitHub then blocks a push that contains a known secret format.

## 4. CLA

Install CLA Assistant (cla-assistant.io) on the repository and link a CLA document, for example a short version based on the Apache Individual CLA. Have a lawyer read it before the first outside contribution. The project document is not legal advice.

## 5. Pin gitleaks

In `.github/workflows/guard.yml`, replace `gitleaks:latest` with the current version tag, so a new gitleaks release cannot change results without a PR.

## 6. Labels and templates

Optional: labels `bug`, `feature`, `windows`, `linux`, `mcp`, `design`.
