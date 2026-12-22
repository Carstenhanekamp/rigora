# Database

The app's data model as a diagram: tables with their fields, types and relations, read from the code, with live row counts and a few sample rows for Payload collections. Read only: Rigora never connects to the database itself, and changes go through an AI tool.

## The screen

- **Top bar**: the number of collections (Payload) or tables, and *read only*. With more than one place to reach Payload, a switch *Local / Production / Staging*, the same places and choice as on the Content screen.
- **Find table**: opens the best match in the focus view, with up to ten matches as buttons.
- **Diagram**: one card per Payload collection or global, per Prisma model and per Supabase table, with its fields (`name  type`, relations as `→ customers`) and, once Payload answers, the number of rows (`invoices 1,284`). Lines run from a relation field to the table it points to. Up to twelve tables all lines show, with those of the selected table dark. With more tables the lines of one table show while you point at it, and the tables it has nothing to do with fade (decision 0111). Cards show up to twelve fields; a relation of a field that does not fit starts at *+ n more*. The diagram comes from the code and shows at once; counts fill in after.
- **Focus view** (more than twelve tables, or a search): a click on a table puts it in the middle with all its fields, the tables it points to on the left (*Points to*) and the tables that use it, with the fields that do, on the right (*Used by*). Click one of those to go on from there, or *All tables* to go back.
- **Detail**: the file and the row count (`collections/Invoices.ts · 1,284 rows`), every field with its rules (relation, options, list, unique, required), *Points to* and *Used by* with a button per table, *Sample rows*, *Open in editor* and *Copy prompt*, which copies a prompt with the table and its fields, so you can add what you want changed.
- **Access rules** (Supabase): the row level security policies of the table, each with its command (select, insert, update, delete or all) and roles; open one for its conditions and the migration it comes from. Without policies nobody gets in through the API, only the server. A table in `public` without row level security says *RLS off* on its card. Rigora shows the rules as written: it does not say whether a rule is safe, and does not read helper functions, `grant` or `revoke`.
- **Sample rows**: the newest five rows of a Payload collection, one line each: the title field and up to three simple fields, as on the Content screen. Fields with `hidden` are never asked for. Auth collections (`users` and others with `auth`) show their count but never rows. Without a login the section shows *Sign in*, which opens the Content screen on the same place; sign in (and, for a hosted address, *Trust address*) there.
- **Compare with**: pick a branch, for example `staging` before a merge. Fields that exist only here, only there, or have another type turn orange; a table that exists only on that branch shows as a dashed card. Policies and row level security that differ count too. The detail names up to three differing fields, then the number of the rest.

## Where the model comes from

| Source | Files | What is read |
|---|---|---|
| Payload | objects typed as `CollectionConfig` or `GlobalConfig` (also with `satisfies`) | `slug`, fields with `type`, `relationTo`, `options`, `required`, `unique`, `hasMany`; fields in `row`, `collapsible` and unnamed tabs count as the table's own |
| Prisma | `schema.prisma` in the root, `prisma/*.prisma`, `prisma/schema/*.prisma` | models and their fields; enums as options; `@id` and `@unique` as unique; a field without `?` or `[]` as required |
| Supabase | `supabase/migrations/<version>_<name>.sql` | tables, columns, enums, foreign keys, unique, `not null`, and row level security, added up in the order of the versions |

Supabase tables come from the migrations only (decision 0110): Rigora does not sign in to Supabase, so a table or policy made in the Supabase dashboard without a migration does not show. `public.` is left off a name; another schema stays (`private.log`). What a `do` block or a function does is not read; when a `do` block or an event trigger sets access and Rigora cannot tell what, the table says so. The policies on Supabase's own tables, such as `storage.objects`, are not shown.

The other branch is read with Git (`git grep` and `git show`), without switching branches.

## Live data

Counts and sample rows come from the project's own Payload REST API with the Content screen's login, never from a database connection, and Rigora stores no database credentials (decision 0058). Everything from the Content screen applies: the places come from the `dev` script and from Hosting (https, public names only), a hosted login belongs to one address and is never sent to another, and a hosted address is trusted once per computer. Counts use one `limit=1` request per collection and are kept a minute per place. Prisma models, Supabase tables, globals and tables without a reachable Payload show no count and no error.

## Not yet

- Counts and rows for Prisma models and Supabase tables (they would need a database connection or a login).
- Views and functions of a Supabase database, and `supabase/schemas/`.
- Drizzle schemas and reading a live Postgres or SQLite schema.

## MCP

`rigora_get_db_schema` gives one line per table; with `table` its fields and rules, and a Supabase table's policies (a condition is cut at 200 characters, with its file); with `compare` the differences with that branch. It reads the code only; row counts per collection are in `rigora_content`.

Problems in the Payload config (open write access, a secret in the code, uploads without alt text, content without drafts) are listed on the Issues page, with a link back here. See [Issues](issues.md#payload).
