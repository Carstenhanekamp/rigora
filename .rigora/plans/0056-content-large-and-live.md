---
status: approved
step: done
branch: feat/content-live
---

# Plan 0056: edit a record large, connect the live site, Blog on production

A record with twenty fields is edited in a column of 300 px. The live site shows on Content only for who knows that Hosting needs a production address first. Blog has no live side at all, and its empty screen does not say what Rigora did find.

- **Large editor** (Content): *Groot openen*, or a double click on the row, gives the form the width of the table. Short fields side by side, long text over the full width, the save buttons always in view. The same form, unsaved edits and checks as the small one. A new record opens large.
- **Choices from a constant**: `options: CATEGORIES` and `options: [...CATEGORIES]` are read when the constant is in the same file. A value that is not among the known options shows as it is, never as empty.
- **Connect the live site**: without a production address in Hosting, Rigora asks the domains of Domeinen, without a login, whether they run this Payload (`/api/access` lists every collection). One button on Content and Blog, with the address on it, saves it as the production address in Hosting.
- **Blog on production and staging**: the same switch, addresses, trust and login as Content (decisions 0036 and 0081). Buttons say where a save goes. Claude's buttons are there only on the dev server, because MCP stays on localhost.
- **Empty Blog screen**: names the collections that were found, with *Naar Content* and *Blog laten maken door Claude* (a task that ends in a pull request).

MCP: no new tool; `rigora_content` and `rigora_blog` stay on the dev server.

Done: tests for options, finding and linking the live site, Blog on a hosted address and the new prompt; checked in the preview; docs.

Out of scope: editing rich text, images and relationships on Content; moving a record or post from local to production.
