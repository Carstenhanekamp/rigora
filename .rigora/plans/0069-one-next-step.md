---
status: approved
step: build
branch: fix/fix-page-width
---

# Plan 0069: One next step

## Goal

Every screen of the loop tells the user what to do now, with a button that does it. Source: remarks of the maintainer on the Fix page, Security and Workflows (2026-12-21).

## Steps

1. **Full width.** The Issues screens and the Fix page fill the window, like every other page.
2. **True reasons.** A failed install shows the error, not the line with the path of the log. "No access" and "no answer" from GitHub are two different things. The second review says why it did not run.
3. **An install that fails because of Rigora.** The path of Rigora's own esbuild stays out of the commands it starts.
4. **Next step.** One card at the top of the Fix page, with one primary button per state. Rigora opens the pull request when Claude could not (decision 0104).
5. **Start the reviews.** A button for each AI review on Security.
6. **Workflows.** A new feature goes to Claude and starts with a plan (decision 0105). A project without steps gets one button to set them up.

## MCP

No new tool: features are tasks, so `rigora_task` lists them. `rigora_report_security_findings` stays the way a review reports.

## Done when

- A task that waits for the user always shows one next step.
- `npm ci` in a project with another esbuild works after a component preview was opened.
