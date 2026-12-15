# 0073 A second Claude reviews before a task's PR is ready, and only reads

Green checks do not show that a point of the task was skipped or that a screen lost something. The user reviewed the first real PR with a second Claude session and wanted Rigora to do that step.

Decision: after Rigora's checks are green, a fresh `claude -p` (same model and effort) reads the checked commit in the clean check folder. It has `Read`, `Grep`, `Glob` and what Claude Code itself counts as reading in Bash (`git diff`, `git log`), no edit tools and no MCP server, and answers through `--json-schema`. Something blocking, or no answer at all, means *Jij bent aan zet*. On by default; the switch is in Instellingen because it costs a second run on the user's own Claude plan.

No allow rule such as `Bash(git diff:*)`: rules match on the start of a command, so it would also allow `git diff --output=<file>`. A review with the real Claude Code overwrote a file that way.

Not chosen: letting the first Claude solve what the second one found. Two models can keep each other busy without a person who looks; the user decides, with *Verder in Claude Code*.

Packages: a task whose issues are all OSV findings may also run the package manager's lookup and update commands. Other tasks may not, so a code fix does not bring new versions along. Installing a new version runs its install scripts, on the user's computer and after the user's click on *Pakketten bijwerken*.

*Verder in Claude Code* uses Claude's own links: `claude-cli://open` (documented) and `claude://code/new?folder=…` (documented for SSH; the local `folder` was read from the app, so a new version can change it). Both only fill the prompt in. The prompt is always on the clipboard too, and *Alleen kopiëren* skips the link.
