---
status: approved
step: done
branch: feat/content-rich
---

# Plan 0057: Content: rich text, photos, galleries, groups and lists

Goal: a record on the Content screen is edited in Rigora, also its long text, its photos and its gallery, so the
user no longer opens Payload's admin for a normal project page.

## Steps

1. Index: a group, a named tab and an array keep their own fields (`Field.fields`), rows, tabs and collapsibles
   inside them flattened as at the top. Index `SCHEMA` 10 → 11.
2. `editable` (contentFields.ts): also rich text, an upload to one collection (single or `hasMany`), and a group or
   array whose fields the index knows. Relationships, blocks, json and polymorphic uploads stay read only.
3. content.ts: rich text goes to the screen as Markdown (`toMarkdown`, the Blog's converter, also inside groups and
   rows) and back with `fromMarkdown(markdown, original, headings)`; unchanged Markdown sends the original value.
   A group or row is saved over its original (matched by row `id`), so fields the index does not know stay.
4. Media for any upload field: `content.media` (thumbnail, file name, size), `content.mediaList` (search),
   `content.upload` (a new image: png, jpeg, gif, webp or avif up to 10 MB, with alt text when the media collection
   has an alt field). Only to a collection an upload field of the project points to. Shared with the Blog's
   featured image code.
5. Screen: Markdown text area for rich text; a photo tile with Kiezen, Uploaden, Weghalen; groups as a titled block;
   lists as rows with Omhoog, Omlaag, Weghalen and Rij toevoegen; a list of only one photo (a gallery) as a grid.
6. Tests (converter in nested values, save merge, upload checks, parser), docs `docs/screens/content.md`.

## Out of scope

Relationships and blocks (read only, "in Payload"), field labels from the config, conditions and per-field
validation (Payload answers on Opslaan), deleting media, SVG uploads.
