---
status: approved
step: done
branch: feat/ai-visibility-fixes
---

# Plan 0065: Send to Claude on AI visibility

Pages, Technical and Issues send each problem to Claude; AI visibility showed problems without a way to act on them.

## Steps

1. Checks: the AI signals that were only counted on the screen become issues of the report, so they get a key, a
   button and an MCP line. `ai-org` (no Organization schema on the homepage) and `ai-article` (articles without
   Article schema) reach the Issues page. `llms-missing` and `llms-pages` (indexable pages not in llms.txt) stay on the
   screen only: llms.txt is optional.
2. Signals for AI: a row with a warning sends its issue (`issuePrompt`, the key of Issues). AI crawlers: the `ai-bots`
   issue gets the same button in the card header.
3. Test questions: when no model named the site or gave it as a source, the Question panel sends a task to make the
   site answer that question: the page that should answer it (or a new one), the answer under the question as a
   heading, facts from the project only, FAQPage schema, llms.txt, and in the report the sites outside the code that
   should mention it, starting with the domains the models cited. The question and those domains go in as quoted data.
   Key `findability:aitest:<site>:<question>`.
4. Tests for the new issues and the prompt, docs.

## Out of scope

Sending all questions at once; the answers in detail over MCP; work outside the site (directories, reviews).

Done: tests for the new issues and the prompt, the buttons checked in a server render with a test report, docs. Not checked in the running app.
