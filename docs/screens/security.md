# Security

Every security finding of the project on one screen: leaked secrets, vulnerable dependencies and code issues. The scanners are free, run on this computer and need no account; no code leaves the computer.

## The screen

- **Key figures**: open findings per severity (critical, high, medium, low) and how many were resolved since the run before.
- **Issues**: worst first, with the place (file and line, package, commit), severity, source and status. *Open* shows what still needs work; *All* also shows false positives and what the last run no longer found (*Resolved*). An empty list says whether everything was checked. *Explain* opens the same finding on Issues, in plain words.
- **Copy for your agent** sends the finding, its place and the fix as a line for your agent (see [Tasks](../tasks.md)); the row then shows the state of the task, as on Issues. *Send all to Claude* opens a window with the worst 20 findings that are not with Claude yet. Known leaks in packages have no button of their own: *Update packages* sends them together. For a leaked key Claude cleans the code and names the key under *Before the deploy*; you revoke it yourself.
- **Detail**: the rule, the description, the fix (for example the version to update to) and *Ignore as false positive*.
- **The three scans**: one card per question: leaked keys, unsafe code, packages with known leaks. Each has its last run, what it found, and its own *Scan* or *Try again* with the reason when it failed. *Install and scan* installs what is missing: Rigora downloads it into its own tools folder (Gitleaks and OSV-Scanner from their GitHub releases, checked against a fixed SHA-256; Semgrep CE with pip into a private Python environment, which needs Python 3.10 or newer). A scanner you installed yourself is used first. *Show the three tools* names them.
- **Not fully checked**: shows as long as a scan failed or never ran, with how many of the three worked. A scan that fails keeps the findings of the last good one.
- **Scan now** runs every installed scanner side by side; it can take a few minutes. You can open other pages meanwhile: the sidebar shows which scanners still run, and each card says *Running* until it is done.
- **Reviews by AI tools**: *Start* on *Claude /security-review* runs a read-only Claude in the background, the same task as *Second look by Claude* on the Checks tab. The Cloudflare skill and Aikido need the skill or login in your own Claude Code, so *Start* opens Claude Code in the project with the request filled in (or copies it, when *Continue in* in Settings is on copy); you send it. The result shows when the tool has reported it.
- Once you have scanned, OSV-Scanner runs again by itself when a lockfile changes, for example after an update or a pull (decision 0075). The scanners you have used run once more when the merge of a task's pull request has reached your folder. Otherwise they only run on a click.

## Sources

| Source | What | How |
|---|---|---|
| Semgrep CE | code | `semgrep scan --config p/default --metrics=off`; ERROR is high, WARNING medium, INFO low |
| Gitleaks | secrets in the Git history | `gitleaks detect --redact`; every leak is critical, and the secret itself never reaches Rigora |
| OSV-Scanner | dependencies | lockfiles; the advisory's severity, else its CVSS score |
| Claude /security-review, Cloudflare security-audit, Aikido | logic errors scanners miss | the AI tool reports through `rigora_report_security_findings`; each report replaces the previous one |

OSV-Scanner asks osv.dev about the package names and versions in your lockfiles; Semgrep downloads its rules. Neither sends code.

A finding keeps its status when code above it moves: keys use the rule, the file and the nth hit, not the line.

On the Issues page critical and high count as errors, medium and low as warnings (decision 0014).

Risks in the Payload config itself (write access for everyone, a secret in the code) are not a scan: they are read from the code and listed on the Issues page under Database. See [Issues](issues.md#payload).

## A branch

The *Branch* card, on this page and on Issues, compares a branch with your base branch (plan 0070, step 6). Choose a branch and click *Scan branch*: Rigora makes clean copies of the branch and of the base in its cache folder, runs the installed scanners (Semgrep, Gitleaks, OSV-Scanner) on both, and removes the copies. Rows say *New on this branch* or *Fixed on this branch*; what both have is only counted. It uses what was fetched last when GitHub cannot be reached, and says *newer commits* when the branch moved after the scan. A scanner that fails on either copy is named and left out, so it never calls everything new. Your own folder is never touched. Code issues from the index are not compared yet: they follow your folder's branch.

## Where it is stored

- The last run per source: Rigora's cache folder, on this computer only.
- False positives: `.rigora/ignored.json`, shared through Git, the same list the Issues page uses.

## Not yet

Ticket fields and GitHub Issues sync, a scan after every commit, and Gitleaks on files that are not committed yet.

## MCP

- `rigora_list_security_issues`: counts per severity, then one line per open finding; `scan: true` runs the scanners first. `branch` gives what is new and what is fixed on that branch compared with the base branch; it scans when the branch has a newer commit than the last scan, or with `scan`.
- `rigora_report_security_findings`: for AI audits and Aikido.
