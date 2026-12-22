---
status: accepted
date: 2026-12-22
---

# The data model of a Supabase project comes from its migrations

**Decision.** Rigora reads `supabase/migrations/*.sql` and adds them up to tables, columns, enums, relations and row level security policies (plan 0072).

**Why.** The migrations are in the repository, so there is no login and no key (in line with decision 0058), it works offline, and another branch can be compared with Git. A trial on a real project gave the same tables and columns as the types Supabase generates.

**Alternatives.**
- The generated TypeScript types (`supabase gen types`): easy to read, but not every project has the file, its place differs, it can be out of date, and SQL types and unique are missing.
- Supabase's API or a database connection: shows what really runs, with row counts, but needs a token or database credentials on the user's computer. Can be added later.
