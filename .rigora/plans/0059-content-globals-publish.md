---
status: approved
step: done
branch: feat/content-round1
---

# Plan 0059: Content: globals, a check before Opslaan, Publiceren and Bekijk op site

Goal: Content covers what a site owner does every week in Payload. Round 1 of the Payload review (2026-12-17):
site settings (a global) were missing, a refused save only said so after the round trip and in English, and
publishing and seeing the page needed Payload's admin and the browser.

## Steps

- [x] Index: number limits (`min`, `max`, `minLength`, `maxLength`, `minRows`, `maxRows`) and `filled` (a
  `defaultValue` or `hooks`, so Payload fills an empty value). Schema 13.
- [x] Adapter: `global(slug)` with GET and POST (`/api/globals/<slug>`, answer `{ result }`); `PayloadError.fields`
  from a ValidationError.
- [x] Content: a global is a collection of one document behind the same calls (`id` = slug), listed after the
  collections; `problems()` checks before the save; refusals in Dutch with `pathLabel()`; `publish` on save:
  `publish` sends the changes with `_status: published`, `unpublish` only `{ _status: "draft" }` (as Payload's
  admin); a list reports `drafts` when its rows have `_status`.
- [x] Screen: Globals in the nav, a global opens large; *Status* column; *Concept opslaan*, *Publiceren*,
  *Offline halen*; *Bekijk op site* through the page route (`postPath` from Blog); problems under their field.
- [x] MCP: `rigora_content` lists globals and shows one.
- [x] Tests: `contentPublish.test.ts`, datamodel limits; docs `docs/screens/content.md`.

## Out of scope

Localized fields, live preview of drafts, custom `validate` functions, versions (round 2).
