# 0034 Scanners are downloaded on a click, not bundled

Date: 2026-12-14

## Choice
*Installeren* downloads the scanner into Rigora's own tools folder. Gitleaks and OSV-Scanner come from their official GitHub releases at a fixed version, checked against a SHA-256 in the code. Semgrep CE goes into a private Python environment via pip at a fixed version.

## Options
- Bundle in the app download: no wait on first use, but about 60 MB more per platform, every binary must be signed and notarised with the app, and Semgrep is a Python program that would need its own Python inside the app.
- Leave it to the user (as before): an extra step outside the app for people who are not developers.
- Download on click (chosen): the app stays small, the user decides, and a changed file on GitHub is refused because its checksum does not match.

## Limit
Only Semgrep itself is pinned (by version, not hash); its dependencies follow Semgrep's own version ranges. pip fetches them from PyPI over HTTPS, wheels only (`--only-binary=:all:`), so no build code runs.
