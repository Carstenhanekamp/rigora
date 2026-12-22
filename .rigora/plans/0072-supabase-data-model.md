---
status: approved
step: ship
branch: claude/supabase-database-display-5ca287
---

# Plan 0072: The data model of a Supabase project

## Goal

A project with its database in Supabase shows its tables on the Database page, like Payload and Prisma projects do. Today it says *No data model found*. A database with fifty or more tables stays readable.

## Data

- **Source**: `supabase/migrations/*.sql`, read in file name order and added up to the schema they lead to. From the code only: no connection, no login, no key (decision 0110).
- **What is read**: `create table`, `alter table` (add, drop and rename a column, type, `not null`, foreign key, unique, rename), `drop table`, `create type … as enum`, `alter type … add value`. For access: `enable` / `disable row level security` and `create`, `alter` and `drop policy`. Everything else (functions, triggers, inserts, `do` blocks) is skipped.
- **Per table**: columns with type, relation (`references`), enum values as options, required (`not null`, primary key) and unique. `public.` is left off the name; other schemas keep theirs (`private.log`). A reference to a table outside the migrations (`auth.users`) shows as text, without a line.
- **Access per table**: row level security on or off, and the policies that are left after all migrations: name, command (select, insert, update, delete, all), roles, permissive or restrictive, and the `using` and `with check` conditions as written.
- **File**: the migration that creates the table, so *Open in editor* works.

## Steps

1. **Parser.** `parseSupabase(files)` in `packages/index/src/datamodel.ts`, next to `parsePrisma`. It splits SQL on `;` outside strings, comments and `$$` bodies. No new dependency.
2. **Reading.** `readDataModel` reads the folder; `schemaFilesAt` also returns the migrations of another branch, so *Compare with* shows which tables and columns a branch adds. `DataTable` gets kind `table` and source `supabase`.
3. **Row level security.** The detail panel gets a section *Access rules*: per policy its name, command and roles, with the condition when you open it. RLS on without a policy says *No access through the API, only for the server*. A table in `public` with RLS off says *RLS off* on its card. *Compare with* also marks policies and RLS that differ, so a branch that only changes access never reads as *no differences*.
4. **MCP.** No new tool: `rigora_get_db_schema` answers for these tables too, and with `table` lists its policies. Its description and the count line name Supabase.
5. **Large models.** A *Find table* field in the top bar. It opens the best match in the focus view (step 7), with the other matches as buttons.
6. **Texts.** Empty state, copy prompt (a change is a new migration, never an edit of an old one) and `docs/screens/database.md`.
7. **Calm diagram** (added 2026-12-22, decision 0111). With more than twelve tables the overview has no lines until you point at a table: then its lines show and the tables it has nothing to do with fade. A click opens the focus view: the table in the middle, *Points to* on the left, *Used by* on the right, *All tables* to go back. Up to twelve tables everything stays in one picture with all lines.
8. **Relations in the detail panel.** *Points to* and *Used by* as buttons that open that table.

## Board

Database, as built in plan 0010. The search field and *Access rules* are new and use the existing input and list styles.

## Out of scope

- Row counts and sample rows, and tables made in the Supabase dashboard without a migration: both need a login to Supabase.
- A verdict on access: Rigora shows the rules as written. It does not work out what a helper function such as `is_team_member()` allows, and does not read `grant` and `revoke`.
- An issue on the Issues page for a table without RLS: a good next step, in its own plan.
- Policies made inside a `do` block, and those on Supabase's own tables (`storage.objects`).
- Views, functions, `supabase/schemas/`, Drizzle.

## Done when

- [x] Parser tests: create, add, drop, rename, enum, foreign key, `;` in a string and in a `$$` body, a dropped table
- [x] Checked against the generated TypeScript types of a real project: same tables and columns
- [x] Policy tests: create, alter, drop, dropped and created again, no `for` (all) and no `to` (public), RLS off again
- [x] Compare with a branch shows an added table, column and policy
- [x] Search tested on the screen with more than fifty tables
- [x] Overview, focus view and relations tested on the same database, also for the table with the most relations
- [x] Docs page updated; guard, typecheck and tests green
