# 0084: Content deletes records, only after a confirm and never through MCP

Date: 2026-12-17. Plan 0060.

Rigora said "never deletes records" (decision for round 0). The Payload review asked for a full editor, so the
Content screen now deletes, with these limits:

- Only from a click in the screen, after a dialog that names the record and says it cannot be undone. The MCP
  server has no delete, duplicate or restore: an AI never removes content.
- The sidecar first reads the record and compares `updatedAt` with what the screen showed; when it differs, nothing
  is deleted.
- Never a record of an auth collection (accounts) and never a global.
- Terugzetten of a version follows the same `updatedAt` check, and lands as a draft when the collection has drafts,
  so the live site changes only on Publiceren.

A delete is for good, also on a collection with Payload's `trash` option (Payload's REST DELETE does not move to the
trash). Rejected: a trash or copies in Rigora.

Terugzetten on a global with drafts does not use Payload's restore (that also overwrites the live global): Rigora
saves the old version as a new draft.
