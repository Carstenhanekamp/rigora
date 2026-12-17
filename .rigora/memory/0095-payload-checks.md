# 0095 Payload checks read the code on every refresh, and belong to Database

Date: 2026-12-17

## Choice
- Payload's rules run on the files with a collection or a `buildConfig` import each time Issues or `rigora_list_issues` asks, not in the cached index. The issues have source `payload`, area `database`, and a `fix` text of Rigora's own.
- Only rules that are a risk from the code alone: write access that always returns true, a fixed secret, an image upload without a required alt text, public content without drafts. `access.create` alone is a warning, because a form for visitors needs it.
- An open create alone has its own key (`open-create`), so ignoring it for a form never hides a later open update or delete (`open-write`).
- Fixes that change the schema of a table with rows (alt required, drafts) ask for a migration of the existing rows first and forbid accepting a push or migration that empties a table: `required` becomes NOT NULL in SQL, and `_status` starts as draft.
- Skipped: `db.push` (Payload's Postgres and SQLite adapters push only when NODE_ENV is not production) and `cors: '*'` / `csrf: []` (with `*` a browser never hands another site a logged-in answer; an empty csrf list is the default, and whether it matters depends on serverURL and the cookie settings).

## Why
- A few small files per refresh are cheaper than a cache schema bump that other branches also touch, and a changed rule needs no re-index.
- Database is the screen that shows the collections; Beveiliging lists scans with their own runs and resolved state.
- A `fix` on the issue gives Claude the change to make, without putting project text in the instruction part of the prompt.

## Options
- Findings of a new security source: they would need a scan click and a cached run, for something that is known the moment the file changes.
- A new area `payload`: there is no Payload screen to link to.
