---
status: approved
step: done
branch: feat/content-round3
---

# Plan 0061: Content: blocks, and Claude fills empty text as a draft

Goal: round 3 of the Payload review (2026-12-17). Pages built from blocks could not be edited in Rigora, and Claude
could help on Blog but not on other collections.

## Steps

- [x] Index: a `blocks` field gets `blocks` (slug, label, fields) from inline objects, a constant in the same file,
  or `const X: Block` in another file (resolved across the project). Schema 14.
- [x] Content: block rows edited per known type (`blockOf`), other types sent back as Payload has them; the check
  before a save knows block rows (`minstens 1 blok`, `hoogstens N blokken`).
- [x] Screen: block rows in `Rows` with the type's name; add one type or pick from a menu.
- [x] MCP: `rigora_content` with `id` shows one record; `rigora_content_draft` saves a draft only (off by default,
  denied in task runs, like `rigora_blog_draft`).
- [x] Screen: *Laat Claude aanvullen* in *Meer*, a task with the empty text fields by name, its chip in the row.
- [x] Tests `contentBlocks.test.ts`, `contentDraft.test.ts`, index blocks; docs.

## Out of scope

Blocks inside rich text, nested block types resolved through more than one level of imports, Claude for records
on production or staging, creating records through MCP.
