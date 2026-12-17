# Beveiliging

Every security finding of the project on one screen: leaked secrets, vulnerable dependencies and code issues. The scanners are free, run on this computer and need no account; no code leaves the computer.

## The screen

- **Key figures**: open findings per severity (kritiek, hoog, middel, laag) and how many were resolved since the run before.
- **Issues**: worst first, with the place (file and line, package, commit), severity, source and status. *Open* shows what still needs work; *Alles* also shows false positives and what the last run no longer found (*Opgelost*).
- **Naar Claude** sends the finding, its place and the fix to Claude as a task (see [Taken bij Claude](../tasks.md)); the row then shows the state of the task, as on Issues. *Alles naar Claude* sends the worst 20 findings that are not with Claude yet; click again for the next batch. Known leaks in packages have no button of their own: *Pakketten bijwerken* sends them together. For a leaked key Claude cleans the code and names the key under *Voor de deploy*; you revoke it yourself.
- **Detail**: the rule, the description, the fix (for example the version to update to) and *Negeren als vals positief*.
- **Bronnen**: each source with its last run. A scanner that is not installed shows *Installeren*: Rigora downloads it into its own tools folder (Gitleaks and OSV-Scanner from their GitHub releases, checked against a fixed SHA-256; Semgrep CE with pip into a private Python environment, which needs Python 3.10 or newer). A scanner you installed yourself is used first.
- **Scan nu** runs every installed scanner side by side; it can take a few minutes. You can open other pages meanwhile: the sidebar shows which scanners still run, and *Bronnen* says *Bezig* until each one is done.
- Once you have scanned, OSV-Scanner runs again by itself when a lockfile changes, for example after an update or a pull (decision 0075). The scanners you have used run once more when the merge of a task's pull request has reached your folder. Otherwise they only run on a click.

## Sources

| Source | What | How |
|---|---|---|
| Semgrep CE | code | `semgrep scan --config p/default --metrics=off`; ERROR is hoog, WARNING middel, INFO laag |
| Gitleaks | secrets in the Git history | `gitleaks detect --redact`; every leak is kritiek, and the secret itself never reaches Rigora |
| OSV-Scanner | dependencies | lockfiles; the advisory's severity, else its CVSS score |
| Claude /security-review, Cloudflare security-audit, Aikido | logic errors scanners miss | the AI tool reports through `rigora_report_security_findings`; each report replaces the previous one |

OSV-Scanner asks osv.dev about the package names and versions in your lockfiles; Semgrep downloads its rules. Neither sends code.

A finding keeps its status when code above it moves: keys use the rule, the file and the how-manieth hit, not the line.

On the Issues page kritiek and hoog count as errors, middel and laag as warnings (decision 0014).

Risks in the Payload config itself (write access for everyone, a secret in the code) are not a scan: they are read from the code and listed on the Issues page under Database. See [Issues](issues.md#payload).

## Where it is stored

- The last run per source: Rigora's cache folder, on this computer only.
- False positives: `.rigora/ignored.json`, shared through Git, the same list the Issues page uses.

## Not yet

Downloading the scanners from the app, a *Claude bezig* status, ticket fields and GitHub Issues sync, a scan after every commit, and Gitleaks on files that are not committed yet.

## MCP

- `rigora_list_security_issues`: counts per severity, then one line per open finding; `scan: true` runs the scanners first.
- `rigora_report_security_findings`: for AI audits and Aikido.
