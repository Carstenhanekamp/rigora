# Media

The photos of the project's own Payload: every file of its upload collections, where each one is used, its alt text, new uploads, and deleting a photo that nothing uses. Same places (*Lokaal*, *Productie*, *Staging*), *Adres vertrouwen* and login per address as on [Content](content.md).

## The screen

- **Foto's**: 24 per page, newest first, with the thumbnail, the file name and the size in pixels. Search looks in the file name. With more than one upload collection (collections an upload field of the project points to), a switch picks one.
- **Niet gebruikt**: no record or global of the project refers to the photo. **Groot**: the file is over 1 MB or wider than 3000 px; such a photo makes pages slow.
- **Niet alles nagekeken** (top of the grid): Rigora could not read every record, because there are more than 2,000 or because your account may not read a collection. *Niet gebruikt* is then not certain, and *Verwijderen* is not offered.
- **Detail**: a larger preview, the size in pixels and bytes, the **Alt-tekst** (when the collection has an `alt` text field; *Alt-tekst opslaan* saves it on the photo at once, and not when someone changed the photo in Payload in the meantime), **Gebruikt in** (the records by their title field, with their collection; a global by its name) and *Open in Payload*.
- **Uploaden** (top bar): png, jpeg, gif, webp or avif up to 10 MB, with its alt text when the collection has an alt field. On a hosted Payload the button says *Uploaden op productie* or *op staging*.
- **Verwijderen**: only for a photo nothing uses, after a dialog that names the file and says it cannot be undone. Right before the delete Rigora reads every record again; when anything uses the photo now, or not every record could be read, it does not delete (decision 0090).

## How Rigora finds where a photo is used

For every collection and global it reads the records at depth 0, the draft and, for collections with drafts, the published version, 100 at a time and at most 2,000 per check. Upload fields the index knows (also in groups and lists) count by their value; rich text counts its upload nodes. Blocks, json fields, and fields the index does not see (from a plugin such as the SEO plugin's `meta.image`, or from a helper function) count every id-like value in them, so a photo is rather marked as used once too often than deleted while a page shows it. A check is kept for a minute while you page and search; opening the screen or switching place checks again.

## Not yet

- Older versions in a record's history are not read; restoring one in Payload can bring back a link to a deleted photo.
- Cropping, focal point, replacing the file of a photo, and other fields of the media collection than `alt`: in Payload.
- More than 2,000 records: *Niet gebruikt* is then not certain and *Verwijderen* is off.
- Clicking a record under *Gebruikt in* does not open it yet.

## MCP

- `rigora_content` with `media: true` gives the photos of an upload collection (`collection`, else the first): one line with the number of files, how many are not used, without alt text and large, then 50 files per page (`page`) as short lines (id, file name, size in pixels and bytes, how often used, no alt, large). It reads the whole collection up to 2,000 files. Read only, dev server only, with the login of the Content or Blog screen. The usage check also reads the `users` collection (an avatar is a use), but MCP answers only counts.
