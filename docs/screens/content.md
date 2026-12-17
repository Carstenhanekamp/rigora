# Content

The records of the project's own Payload CMS: every collection with its count, the records in a table, and a form for its fields, photos and long text. Rigora reads and saves through Payload's REST API with your own Payload account, so Payload's access rules, hooks and validation apply.

## Before you start

- **Lokaal**: start the project's dev server with *Dev-server starten* on the screen, or `pnpm dev` yourself. Rigora uses `http://localhost:<port>`, with the port from the `dev` script in `package.json`, else 3000, as on the Blog screen.
- **Productie** and **Staging**: add the environment with its `https://` address on Hosting. Or let Rigora find it: without a production address in Hosting it asks the domains of Domeinen (https, public names, without a login) for the project's collections, and when one has them all the top bar shows *Koppel live site* with that address. The click saves it as the production address in Hosting and counts as trusting it. Rigora talks to the Payload at that address's origin; IP addresses, `localhost` and local-network names (`.local`, `.internal`, a name without a dot) are not used. The switch in the top bar shows when there is more than one place to choose. Because the address comes from a file in the repo, Rigora asks once per computer whether you trust it (*Adres vertrouwen*) before it asks for a login there.
- Sign in with your Payload e-mail and password, or an API key. The login for *Lokaal* is the same as on the Blog screen. A hosted Payload has its own login per address, and every call carries the address the login was given for: when the address in Hosting or `package.json` changes while the screen is open, Rigora stops and asks you to sign in again, so a login never goes to an address you did not sign in to. Before a login is sent, the server must have every collection of the project: listed in its `/api/access`, or closed to visitors (Payload leaves such a collection out, and answers 401 or 403 for it). Logins stay in your computer's keychain, never in a file. *Afmelden* removes the login of the current place.

## The screen

- **Collections**: every Payload collection the index found (globals are not listed), with the number of records. A dash means Payload did not let your account read it.
- **Records**: 50 per page, newest first. The first column is the collection's `admin.useAsTitle` field (else `title`, `name` or the first text field), then up to three simple fields and *Gewijzigd*. The search box looks in that first column. A dot marks a record with unsaved changes.
- **Groot openen** (or a double click on a row) gives the form the place of the table: short fields side by side, long text over the full width, the buttons always in view. *‹ Projecten* (the collection's name) goes back; unsaved changes stay.
- **Form**: text, textarea, number, checkbox, select, date and e-mail fields are edited here, unless the collection file marks them `admin.readOnly`. Fields with `hidden` are not shown. A select offers the options in the collection file, also from a constant in the same file (`[...CATEGORIES]`); a value that is not among them still shows. Blocks, json fields, and relationships or uploads to more than one collection show read only; *Open in Payload* opens the record in Payload's admin.
- **Rich text** (Lexical) is edited as Markdown, as on the Blog screen: paragraphs, headings, quotes, lists, **bold**, _italic_, `code` and links. Images, blocks and tables inside the text show as a `<!-- upload 1 -->` line and stay as they are; edit them in Payload. Rich text from Payload 2 (Slate) shows read only.
- **Groups** show as a block with their own fields, **lists** (arrays) as rows with *Omhoog*, *Omlaag*, *Weghalen* and *Rij toevoegen*. A list whose rows are one photo each is a **gallery**: a grid of photos with *Foto toevoegen*. A row keeps its id, so fields Rigora does not show stay as Payload has them.
- **Links** (a relationship to one collection, also with `hasMany`) show the linked records by name, from that collection's title field. *Kiezen*, *Wijzigen* or *Toevoegen* searches that collection by name; *Weghalen* removes the link, not the record.
- **Photos** (an upload field to one collection, also with `hasMany`): the thumbnail, *Kiezen* or *Vervangen* from the photos already in Payload (search by file name), *Uploaden* for a new photo from your computer (png, jpeg, gif, webp or avif, up to 10 MB) and *Weghalen*. A new photo asks for its alt text when the media collection has an `alt` field; it is stored in Payload at once (on a hosted Payload, *Uploaden op productie*), and the record changes only on *Opslaan*.
- **Opslaan** (on a hosted Payload *Opslaan op productie* or *Opslaan op staging*) sends only the fields you changed. When the record changed in Payload since you started editing it, also after you looked at other records in between, Rigora does not save; a record without `updatedAt` (`timestamps: false`) is not saved from Rigora at all; copy your change and choose *Herstellen*. A record that is a draft stays a draft; a published record is saved live, as Payload's own *Save* does. Payload's validation errors show under the form.
- **… toevoegen** opens an empty form, large; *Opslaan* creates the record, as a draft when the collection has drafts. Required fields Rigora cannot edit (a relationship) make Payload refuse; create such records in Payload.
- Rigora never deletes records.

Labels come from the collection file: `labels.plural`, `labels.singular` and `admin.useAsTitle` as plain strings before `fields`, and each field's `label` (a string, or of a translated label the Dutch one, else the English one). A field without a readable label shows its name as words (`vatNumber` as *Vat number*).

## Not yet

- Globals, localized fields, selects with `hasMany`, blocks, sorting by column, labels from a function or a constant.
- Editing the alt text of a photo that is already in Payload (the Blog screen does this for the featured image), and deleting photos.
- A login collection other than `users`.
- Writing through MCP, and MCP on production or staging.

## MCP

- `rigora_content` leaves out auth collections (`users` and others with `auth`). It gives one line per collection with its record count; with `collection` (slug) 50 records per page as short lines (id, title, up to three fields, `updatedAt`); `page` and `search` page and filter. It is read only and uses the dev server only, with the login from the Content or Blog screen when there is one; without it, it shows what Payload shows anyone. On in the Ontwerpen and Bouwen profiles.
