---
status: approved
step: done
branch: feat/media-library
---

# Plan 0062: Media library

Goal: the photos of the project's Payload in one place: which ones are used where, which have no alt text or are too
large, upload new ones, and clean up photos nothing uses, without opening Payload's admin.

## Steps

1. Adapter: `page` takes `draft` and `sort`; `of(slug).remove(id)` (DELETE) and `global(slug)` for Payload globals.
2. `packages/mcp/src/media.ts`: the upload collections (targets of upload fields), a page of files with thumbnails,
   and, separately, the usage: every collection and global at depth 0, published then draft, every locale, also the
   trash, at most 2,000 records per check, known upload fields by type, rich text upload nodes, and every id-like
   value in fields the index cannot read (blocks, json, plugin fields); upload collections by their link fields only.
   Cached a minute per place, login and collection; Vernieuwen and a delete check again.
3. Alt text: `saveAlt` of the Blog becomes `saveAltOn(media, id, change)`, for any media collection.
4. Delete (decision 0090): only an unused file, on a confirmed click; the sidecar checks the usage again without the
   cache and refuses when the photo is used or the check was not complete.
5. Screen `Media` in *Groei en content*: grid, search, paging, *Niet gebruikt* and *Groot*, a detail with a larger
   preview, alt text, *Gebruikt in*, *Uploaden* and *Verwijderen* behind a dialog; loading, empty and error states.
6. MCP: `rigora_content` with `media: true`: counts and 50 short lines per page.
7. Tests (usage detection, delete refusal, alt save, MCP lines), docs page `docs/screens/media.md`.

## Out of scope

Older versions in a record's history, cropping and focal point, replacing a file, opening a record from *Gebruikt in*,
deleting through MCP.
