# Database

The app's data model as a diagram: tables with their fields, types and relations, read from the code, with live row counts and a few sample rows for Payload collections. Read only: Rigora never connects to the database itself, and changes go through an AI tool.

## The screen

- **Top bar**: the number of collections (Payload) or tables, and *alleen lezen*. With more than one place to reach Payload, a switch *Lokaal / Productie / Staging*, the same places and choice as on the Content screen.
- **Diagram**: one card per Payload collection or global and per Prisma model, with its fields (`name  type`, relations as `→ customers`) and, once Payload answers, the number of rows (`invoices 1.284`). Lines run from a relation field to the table it points to; the selected table and its relations are dark. Cards show up to twelve fields. The diagram comes from the code and shows at once; counts fill in after.
- **Detail**: the file and the row count (`collections/Invoices.ts · 1.284 rijen`), every field with its rules (relation, options, list, unique, required), *Voorbeeldrijen*, *Open in editor* and *Kopieer opdracht*, which copies a prompt with the table and its fields, so you can add what you want changed.
- **Voorbeeldrijen**: the newest five rows of a Payload collection, one line each: the title field and up to three simple fields, as on the Content screen. Fields with `hidden` are never asked for. Auth collections (`users` and others with `auth`) show their count but never rows. Without a login the section shows *Inloggen*, which opens the Content screen on the same place; sign in (and, for a hosted address, *Adres vertrouwen*) there.
- **Vergelijk met**: pick a branch, for example `staging` before a merge. Fields that exist only here, only there, or have another type turn orange; a table that exists only on that branch shows as a dashed card. The detail names up to three differing fields, then the number of the rest.

## Where the model comes from

| Source | Files | What is read |
|---|---|---|
| Payload | objects typed as `CollectionConfig` or `GlobalConfig` (also with `satisfies`) | `slug`, fields with `type`, `relationTo`, `options`, `required`, `unique`, `hasMany`; fields in `row`, `collapsible` and unnamed tabs count as the table's own |
| Prisma | `schema.prisma` in the root, `prisma/*.prisma`, `prisma/schema/*.prisma` | models and their fields; enums as options; `@id` and `@unique` as unique; a field without `?` or `[]` as required |

The other branch is read with Git (`git grep` and `git show`), without switching branches.

## Live data

Counts and sample rows come from the project's own Payload REST API with the Content screen's login, never from a database connection, and Rigora stores no database credentials (decision 0058). Everything from the Content screen applies: the places come from the `dev` script and from Hosting (https, public names only), a hosted login belongs to one address and is never sent to another, and a hosted address is trusted once per computer. Counts use one `limit=1` request per collection and are kept a minute per place. Prisma models, globals and tables without a reachable Payload show no count and no error.

## Not yet

- Counts and rows for Prisma models (they would need a database connection).
- Drizzle schemas and reading a live Postgres or SQLite schema.

## MCP

`rigora_get_db_schema` gives one line per table; with `table` its fields and rules; with `compare` the differences with that branch. It reads the code only; row counts per collection are in `rigora_content`.

Problems in the Payload config (open write access, a secret in the code, uploads without alt text, content without drafts) are listed on the Issues page, with a link back here. See [Issues](issues.md#payload).
