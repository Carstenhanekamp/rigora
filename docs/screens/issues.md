# Issues

One place for everything in the project that needs attention. Other screens show no banners; they mark the spot, and the finding is listed here.

## The screen

- **Top bar**: the number of open errors and warnings, a switch between *Open* and *Genegeerd*, and *Fouten naar Claude*, which copies a prompt with the open errors (or all open issues when there are no errors).
- **Fouten** and **Waarschuwingen**: per issue its title, where it is (file or branch) and how long ago, when known, a link to the screen it belongs to, and *Negeren*.
- **Genegeerd**: ignored issues, each with *Terugzetten*.

The sidebar shows the number of open issues, red when one of them is an error.

## One issue model

Every finding has the same shape, so this page, the sidebar counts and the MCP server show it the same way.

| Field | Values |
|---|---|
| Source | `git`, `index`, `domain`, `scanner`, `findability`, `memory` (a decision that still says `[NOG INVULLEN]`) |
| Severity | error or warning |
| Place | a file and line, a branch, a URL |
| Area | the screen it belongs to |
| Key | source + rule + place, so the same finding is never listed twice and an ignore survives a new scan |

## Rules so far

| Rule | Severity |
|---|---|
| CI failed on a branch (Git en omgevingen) | error |
| A component is a probable copy of one that is used more (Componenten) | warning |

## Bouwlog

A *CI mislukt* issue has *Log*: it reads the latest failed run of that branch through the GitHub CLI (`gh`) and shows the lines around the error under the issue, for example the failing test or type error. *Volledige log* opens the run on GitHub. A run that stopped without a failed step (cancelled or too slow) says so. The log is read on the click and not stored. *Naar Claude* on such an issue tells Claude to read the same log with `rigora_git`.

## Bij Claude

*Naar Claude* on an issue (or *Fouten naar Claude* for all errors) adds a task and copies its prompt; paste it in Claude Code or Codex. The issue then shows *In wachtrij* until Claude starts, then *Claude bezig*. *Fouten naar Claude* sends at most 20 issues per task; click again for the next batch. *Pakketten bijwerken* sends known leaks in packages as a task of their own. *Bij Claude* at the top lists every task with its state; *Stoppen* while it waits or runs, *Opnieuw* and *Weghalen* when it failed (also *Opnieuw* on the issue itself), what is still open and *Opnieuw controleren* when it is your turn (*Jij bent aan zet*), the PR when it is done, *Voor de deploy* when a person has to do something first, and *Verder in Claude Code* to take the work over. *Log* shows what Claude says and does in a task Rigora started, live while it runs. A run that stops because the Claude Code login expired waits again and starts after Inloggen. When a task ends, Git en omgevingen reads the branches again, so its branch and PR show. See [Taken bij Claude](../tasks.md).

## Ignored issues

Ignoring writes the key to `.rigora/ignored.json` in your project. Commit that file and everyone on the project sees the same list. An ignore stays when the finding goes away, so it stays ignored if it comes back.

## For AI tools

`rigora_list_issues` gives the counts and one line per open issue: severity, title, place and the screen. `severity` narrows to errors or warnings; `ignored: true` lists the ignored ones.
