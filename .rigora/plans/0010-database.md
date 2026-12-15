---
status: approved
step: done
branch: feat/database
---

# Plan 0010: Database

Self-approved under the autonomous run (v1 screens); the maintainer reviews afterwards.

## Goal

Project document 3.2, board Database: the data model as a diagram (collections and models with fields, types and relations), with the fields that differ from another branch marked. Read only: changing data goes through an AI tool, never through the app.

## Data

- **Payload**: the collections and globals the index already finds, now with each field's relation (`relationTo`), options (`select`), `required`, `unique` and `hasMany`. Fields inside `row`, `collapsible` and `tabs` count as fields of the collection; `group` and `array` stay one field.
- **Prisma**: every `*.prisma` file in `prisma/` (also `prisma/schema/`) or `schema.prisma` in the root: models, fields, enums as options, relations by type, `@unique` and `@id`.
- **Compare with a branch**: the same files read with `git show <ref>:<file>` (collection files found with `git grep` on that ref, so a collection that exists only there shows too). Per table: fields only here, only there, or with another type; tables only on one side.
- Code: `packages/index/src/datamodel.ts` (parsing, diff), `packages/adapters` (files at a ref), `packages/mcp/src/datamodel.ts` (model for the app and the MCP tool).

## MCP

- `rigora_get_db_schema({ table?, compare? })`: without a table, one line per table with its field count and relations; with a table, its fields with type and rules; with compare, the differences with that branch. Profiles Ontwerpen and Bouwen.

## Screen

Board Database: top bar with the number of tables and *Vergelijk met* (a branch); the diagram as cards on a dotted canvas with relation lines; the selected table and its relations in dark, changed fields in the warning colour; a detail panel with the file, the fields with their rules, the differences and *Open in editor*. States: loading, empty (no Payload or Prisma found), error, comparing. Placed in the sidebar between Componenten and Geheugen, as on the board.

## Out of scope

- Row counts, *Voorbeeldrijen* and the Productie/Staging switch: they need a live, read-only database user per environment in the OS keychain. Later, together with Hosting (environments).
- Drizzle schemas and live introspection of Postgres or SQLite.
- *Vraag Claude om wijziging*: comes with the "Naar Claude" task flow (2.6).

## Done when

- [x] Parsing and diff with tests on the fixture and Prisma text
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states, matches the board
- [x] Docs page `docs/screens/database.md`
- [x] Review (subagent): block end at a lone `}`, comments outside strings, multi-file schemas parsed together, diff includes required, unique and options, failed compare falls back to this checkout, null model is an error, answer capped, tokens
