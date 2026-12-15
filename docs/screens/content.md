# Content

The records of the project's own Payload CMS: every collection with its count, the records in a table, and a form for the simple fields. Rigora reads and saves through Payload's REST API with your own Payload account, so Payload's access rules, hooks and validation apply.

## Before you start

- **Lokaal**: start the project's dev server (for example `pnpm dev`). Rigora uses `http://localhost:<port>`, with the port from the `dev` script in `package.json`, else 3000, as on the Blog screen.
- **Productie** and **Staging**: add the environment with its `https://` address on Hosting. Rigora talks to the Payload at that address's origin. The switch in the top bar shows when there is more than one place to choose.
- Sign in with your Payload e-mail and password, or an API key. The login for *Lokaal* is the same as on the Blog screen. A hosted Payload has its own login per address: when the address changes, you sign in again, so a login never goes to an address you did not sign in to. Before a login is sent, the server's `/api/access` must list every collection of the project. Logins stay in your computer's keychain, never in a file. *Afmelden* removes the login of the current place.

## The screen

- **Collections**: every Payload collection the index found (globals are not listed), with the number of records. A dash means Payload did not let your account read it.
- **Records**: 50 per page, newest first. The first column is the collection's `admin.useAsTitle` field (else `title`, `name` or the first text field), then up to three simple fields and *Gewijzigd*. The search box looks in that first column. A dot marks a record with unsaved changes.
- **Form**: text, textarea, number, checkbox, select, date and e-mail fields are edited here. Rich text, relationships, uploads, arrays, blocks and groups show read only; *Open in Payload* opens the record in Payload's admin.
- **Opslaan** sends only the fields you changed. When the record changed in Payload since you opened it, Rigora does not save; copy your change and choose *Herstellen*. A record that is a draft stays a draft; a published record is saved live, as Payload's own *Save* does. Payload's validation errors show under the form.
- **Nieuwe …** opens an empty form; *Opslaan* creates the record, as a draft when the collection has drafts. Required fields Rigora cannot edit (a relationship, an upload) make Payload refuse; create such records in Payload.
- Rigora never deletes records.

Labels come from the collection file: `labels.plural`, `labels.singular` and `admin.useAsTitle` as plain strings before `fields`. Field names are shown as words (`vatNumber` as *Vat number*).

## Not yet

- Globals, localized fields, selects with `hasMany`, sorting by column, field labels from the config.
- A login collection other than `users`.
- Writing through MCP, and MCP on production or staging.

## MCP

- `rigora_content` gives one line per collection with its record count; with `collection` (slug) 50 records per page as short lines (id, title, up to three fields, `updatedAt`); `page` and `search` page and filter. It is read only and uses the dev server only, with the login from the Content or Blog screen when there is one; without it, it shows what Payload shows anyone. On in the Ontwerpen and Bouwen profiles.
