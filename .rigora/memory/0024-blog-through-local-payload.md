---
status: accepted
date: 2026-12-13
---

# 0024: the blog editor goes through the project's own Payload REST API, with the login in the OS keychain

**Context.** The Blog board edits posts. Payload stores them in its own database, and a vibe-coded project's local `.env` may point at a hosted one.

**Decision.** Rigora reads and writes posts only through the project's running local dev server (`http://localhost:<port>/api/<collection>`), with the user's own Payload login or API key. The login is kept in the OS keychain (`keyring` crate, service `rigora`), read by the UI and passed to the sidecar per call; it never goes to a file. Every write is a click (Opslaan als concept, Publiceren). The body is edited as Markdown; Lexical nodes Markdown cannot hold stay untouched as `<!-- type n -->` lines. Plan 0023.

**Why.** Payload's REST API applies the project's own access rules, hooks and validation, so Rigora cannot write what Payload's admin would refuse. Writing to the database directly would skip them.

**Rejected.** Direct database access; Payload's Local API from the sidecar (it would load the project's config and secrets into Rigora); a rich text editor that renders Lexical (a large dependency for a first version); keychain access from Node (no AGPL-compatible keychain module without native code, and AGENTS.md names the `keyring` crate).
