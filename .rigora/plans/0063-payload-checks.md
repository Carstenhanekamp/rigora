---
status: approved
step: done
branch: feat/payload-checks
---

# Plan 0063: Payload checks on the Issues page

Goal: risks in a project's Payload config show on Issues, with a fix Claude can act on, read from the code only.

## Steps

1. Index: `payloadIssues(path, text)` (ts-morph, syntax only) on the CollectionConfig / GlobalConfig objects the index
   already finds and on `buildConfig({ ... })`. `ProjectIndex.payloadIssues()` reads the files with a collection or a
   `buildConfig` import on every call. No change to the cached index (`SCHEMA` stays).
2. Rules: write access for everyone (update/delete error, create alone warning), a fixed secret or fixed fallback
   (error), an image upload without a required `alt` (warning), public content with a slug and rich text but no drafts
   (warning).
3. Issue model: source `payload`, area `database` (the screen that shows the collections), and `fix`, Rigora's own
   text that goes into *Naar Claude* and `rigora_list_issues`.
4. `buildIssues` takes them as its last argument; the sidecar and the MCP server pass them.
5. Tests with small config strings (positive and negative), docs (Issues, Database, Beveiliging).

## Out of scope

`db` push mode and `cors` / `csrf` (not reliably a risk from the code alone), functions imported from another file
(`anyone`), collections written inline in `buildConfig` without a type, a new MCP tool.
