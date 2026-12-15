---
status: approved
step: done
branch: feat/blog-fields
---

# Plan 0042: Blog fields

Approved by the lead as part of building the designed boards (board Blog: the post sidebar and the top bar).

## Goal

Close the gap between the Blog screen and its board: *Categorie*, *Tags*, *Auteur*, *Uitgelichte foto* with its alt text, *Voorbeeld*, *Laat Claude aanvullen* and *Concept door Claude*.

## Data

- **Which fields**: found by the index in the posts collection, by name and type, never a placeholder when a field is missing. Category (`category`, `categories`, `categorie`), tags (`tags`, `tag`, `keywords`) and author (`author`, `authors`, `auteur`) as a relationship to one collection, a select, or (tags only) a text with `hasMany`. The featured image: an `upload` field (`heroImage`, `featuredImage`, `image`, `coverImage`, `cover`, `thumbnail`, else the first single upload). Fields that are `readOnly` or `hidden` in the collection file are never offered and never saved. Kept in `BlogMapping.extras`.
- **Values** go in `BlogFields.extra` and are saved with the post through `blog.save`, with its `updatedAt` conflict check and only what changed. The sidecar checks each value against its field: a relationship takes ids, a select only its options, tags only short strings. A field that is not in `extras` is refused.
- **Choices**: `blog.choices` reads the first 50 records of each related collection (title field only, as the Content screen picks it), through the posts collection's login.
- **Featured image**: `blog.media` reads the media doc (file name, width and height, alt text) and its thumbnail (`sizes.thumbnail`, `thumbnailURL`, else `url`) through the sidecar, with the login, only from the same address as Payload (localhost), only PNG, JPEG, GIF, WebP or AVIF up to 3 MB, returned as a `data:` URL so the app's CSP stays as it is. *Vervangen* picks another existing media doc from a searchable list of 20 (`blog.mediaList`); uploading a new file is not in this slice. The alt text is editable when the media collection has an `alt` text field that is not read only or hidden; `blog.alt` saves it on the media doc with that doc's own `updatedAt` check.
- **Voorbeeld** opens the post's page (`postPath`, the route like `/blog/[slug]` that reads the collection) on the dev server through the existing `open_url` (localhost only, unchanged). Disabled with a short reason when no route matches.
- **Laat Claude aanvullen** and **Concept door Claude** send a task through `useTasks().send`, as the Issues page does. The first asks to fill in a missing meta description (as a draft via `rigora_blog_draft`), focus keyword (`.rigora/config.json`) and alt text (as a proposal in the PR, since no MCP tool writes media). The second asks for a new draft via `rigora_blog_draft`; shown only for collections with drafts.

## MCP

No new tool. `rigora_blog` shows the extras on one line with a post; `rigora_blog_draft` takes `extra` (category, tags, author by field name) through the same checks when editing; never the featured image.

## Out of scope

- Uploading images, cropping (*Uitsnede*), polymorphic relationships, more than 50 choices.
- Voorbeeld for routes with more than one parameter (`postPath` is from plan 0023).

## Done when

- [x] Sidecar: detection, options, media read, alt save with conflict check, refusal of read-only and unknown fields, tested with a fake Payload
- [x] Screen: the fields in the Post panel, featured image with Vervangen and alt text, Voorbeeld, Laat Claude aanvullen, Concept door Claude; loading, empty and error states
- [x] Docs page updated
