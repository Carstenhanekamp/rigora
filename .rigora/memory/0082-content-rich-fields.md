# 0082 Content edits rich text as Markdown, and photos, groups and lists in place

Date: 2026-12-17

## Choice
- Rich text on the Content screen uses the Blog's Lexical ⇄ Markdown converter (plan 0023), also inside groups and rows. Unchanged Markdown sends Payload's original value back, so a save changes only what was typed.
- The index keeps the fields of a group, array and named tab (`Field.fields`). A group or row from the screen is saved over Payload's own value (a row by its id), so fields the index does not see are never lost.
- Photos: choose an existing one, or upload a new one (png, jpeg, gif, webp, avif up to 10 MB, through the sidecar as base64, Payload's multipart form). Only to a collection an upload field of the project points to. The upload is its own click; the record changes on Opslaan.

## Why
- The user asked for it: a project page on their site is mostly a story (rich text in a group) and a gallery (an array of uploads), and both meant opening Payload.
- One converter for Blog and Content: the same rules and the same kept `<!-- … -->` blocks in both places.

## Options
- A rich text editor in the app (Lexical itself): a large dependency, and a second editor to keep in step with Payload's features. Markdown already works on Blog.
- A file path from a Tauri dialog instead of base64: the webview's own file input needs no new permission, and 10 MB fits a sidecar message.
