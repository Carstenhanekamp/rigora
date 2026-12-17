# 0090 Rigora deletes a media file only when nothing uses it, on a confirmed click

Date: 2026-12-17

## Choice
- The Media screen can delete a photo from the project's Payload. Until now Rigora never deleted anything in Payload.
- Only a file that no record or global of the project refers to, and only after a dialog that names the file and says it cannot be undone.
- Right before the DELETE the sidecar reads every record again (not the cached check). It refuses when anything uses the file, or when it could not read every record (more than 2,000, or a collection the login may not read).
- Fields Rigora cannot read by type (blocks, json, plugin fields) count every id-like value in them as a use. A false "used" only hides the button; a false "unused" would break a page.
- Records are never deleted; MCP never deletes.

## Why
- The user asked for a media library that cleans up: unused uploads pile up in Payload, and its admin does not show where a file is used.
- A photo in use is shown on a live page; deleting it breaks that page, and Payload does not stop it everywhere.

## Options
- No delete at all: the library would only show the problem and send the user to Payload's admin for every file.
- Delete with a warning when used: one click away from a broken page on production.
- Trust a cached usage check: a record saved a minute ago would not count.
