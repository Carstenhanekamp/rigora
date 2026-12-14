# 0030 Bouwlog bij een mislukte build

step: check

## Goal
A "CI mislukt op <branch>" issue shows why the build failed: the part of the log around the error, without opening GitHub. Claude gets the same excerpt through MCP, so "Naar Claude" on that issue can fix it.

## Steps
1. Adapter `readCiLog(root, branch)` in `packages/adapters/src/github.ts`: latest failed run on the branch (`gh run list --status failure`), its failed-step log (`gh run view --log-failed`), cut to the excerpt by `ciExcerpt`: timestamps, colour codes and group markers out; from the first `FAIL`, `error TS…` or `##[error]` line near the end up to the last `##[error]`, at most 40 lines; otherwise the last 25 lines. Tests with a recorded log.
2. MCP: `rigora_git` gets `ci_log` (with `branch`): the run, the job and the excerpt.
3. Sidecar RPC `ci.log {branch}`, read on demand.
4. Issues: a "Log" button on CI issues opens the excerpt under the row (mono), with loading, error and empty states and "Volledige log" (opens the run). The Claude prompt for a CI issue says to read the log with `rigora_git` (`ci_log`).
5. Docs: docs/screens/issues.md, MCP tool list.

## MCP tool
`rigora_git` with `branch` and `ci_log: true`: one line with the workflow, job and run URL, then the excerpt.

## Done when
Opening the log of a CI issue shows the failing test or type error within a few seconds; a run with no failed step (cancelled) says so with a link; `rigora_git` returns the same excerpt; tests; docs.

## Out of scope
Rerunning CI, logs of Vercel or Coolify builds, logs on the Git screen (problems live on Issues), storing logs.
