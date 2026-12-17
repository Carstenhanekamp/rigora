---
status: approved
step: done
branch: feat/content-round2
---

# Plan 0060: Content: sorting, filters, Dupliceren, Verwijderen and versions

Goal: round 2 of the Payload review (2026-12-17). Managing records still needed Payload's admin: no sort or filter in
the list, no copy, no delete, no way back to an earlier version.

## Steps

- [x] Adapter: `page()` takes `sort` and `equals`; `duplicate`, `remove`, `versions`, `restore` for collections and
  globals (`/versions`, `/versions/<id>?draft=`).
- [x] Content: `readRecords` sorts on a shown column or `updatedAt` and filters a select, checkbox or `_status`
  column on a known value; `readVersions`, `restoreRecordVersion`, `duplicateRecord`, `deleteRecord`. Restore and
  delete check the record's `updatedAt` first; delete refuses auth collections.
- [x] Sidecar: `content.versions`, `content.restore`, `content.duplicate`, `content.delete`.
- [x] Screen: sortable heads, filters, a *Meer* menu with *Dupliceren*, *Versies* (dialog with *Terugzetten*) and
  *Verwijderen…* (confirm dialog).
- [x] Tests `contentManage.test.ts`; docs.

## Out of scope

Comparing two versions, bulk actions, deleting through MCP.
