# Database

The app's data model as a diagram: tables with their fields, types and relations, read from the code. Read only: Rigora never touches the database itself, and changes go through an AI tool.

## The screen

- **Top bar**: the number of collections (Payload) or tables, and *alleen lezen*.
- **Diagram**: one card per Payload collection or global and per Prisma model, with its fields (`name  type`, relations as `→ customers`). Lines run from a relation field to the table it points to; the selected table and its relations are dark. Cards show up to twelve fields.
- **Detail**: the file, every field with its rules (relation, options, list, unique, required), *Open in editor* and *Vraag Claude om wijziging*, which copies a prompt with the table and its fields.
- **Vergelijk met**: pick a branch, for example `staging` before a merge. Fields that exist only here, only there, or have another type turn orange; a table that exists only on that branch shows as a dashed card. The detail names up to three differing fields, then the number of the rest.

## Where the model comes from

| Source | Files | What is read |
|---|---|---|
| Payload | objects typed as `CollectionConfig` or `GlobalConfig` (also with `satisfies`) | `slug`, fields with `type`, `relationTo`, `options`, `required`, `unique`, `hasMany`; fields in `row`, `collapsible` and unnamed tabs count as the table's own |
| Prisma | `schema.prisma` in the root, `prisma/*.prisma`, `prisma/schema/*.prisma` | models and their fields; enums as options; `@id` and `@unique` as unique; a field without `?` or `[]` as required |

The other branch is read with Git (`git grep` and `git show`), without switching branches.

## Not yet

- Row counts, sample rows and the Productie/Staging switch: these need a read-only database user per environment, kept in the OS keychain. They come with Hosting.
- Drizzle schemas and reading a live Postgres or SQLite schema.

## MCP

`rigora_get_db_schema` gives one line per table; with `table` its fields and rules; with `compare` the differences with that branch.
