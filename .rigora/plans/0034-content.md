---
status: approved
step: done
branch: feat/content
---

# Plan 0034: Content

Approved by the maintainer as part of building the designed boards autonomously (roadmap: CMS management, 5.5).

## Goal

Board Content: the records of the project's own Payload in one place. A switch between the dev server and the hosted environments, the collections with their record counts, a table of records with search and pages of 50, and a form that saves the simple fields on a click, with *Open in Payload* for the rest.

## Data

- **Collections**: every non-global Payload collection from the index (`structure().collections`), with its fields. Label, singular and title field from `labels` and `admin.useAsTitle` in the collection file (string literals before `fields:`), else the slug and the first text field.
- **Where**: *Lokaal* is the dev server, as on Blog (`devUrl`). *Productie* and *Staging* are the environments in Hosting (`.rigora/config.json`) with an `https://` address; their origin is the Payload. The switch only shows when there is more than one. Decision 0036.
- **REST**: `/api/access` once (trust check, drafts per collection), then `?limit=1&depth=0` per collection for its `totalDocs`. A page: `?limit=50&page=n&depth=0&draft=true&sort=-updatedAt&select[...]` with only the shown fields, and `where[<title>][like]=` for the search. One record: `/api/<slug>/<id>?depth=0&draft=true`.
- **Login**: Blog's login function and keychain entry for *Lokaal*; a hosted Payload gets its own entry per project and origin. Before a login is sent, `/api/access` must list every collection of the project.
- **Saving**: only the editable types (text, textarea, number, checkbox, select without hasMany, date, email), only changed values, checked per type in the sidecar. The `updatedAt` check from Blog refuses a save after someone else saved. A draft record stays a draft; a published one is saved live. *Nieuwe …* creates a record, as a draft when the collection has drafts. No delete. Decision 0037.
- Rich text, relationships, uploads, arrays, blocks, groups and the rest show read only, with *Open in Payload*.
- Only index fields leave the sidecar (no auth fields such as `hash`); nothing is cached or written to the project.
- Code: `packages/adapters/src/payload.ts` (`of(slug)`, `access()`, hosted origins), `packages/mcp/src/content.ts`, `contentFields.ts`, sidecar `content.*`, `apps/desktop/src/Content.tsx`. `open_url` also opens `http://localhost:<port>`.

## MCP

- `rigora_content({ collection?, page?, search? })`: one line per collection with its count; with a collection, 50 records per page as short lines. Read only, dev server only, with the Blog/Content login from the keychain when there is one. Profiles Ontwerpen and Bouwen (Bouwen holds every read tool, as the profile test requires).

## Out of scope

- Writing through MCP; MCP on production or staging.
- Globals, localized fields, multi-selects, field labels from the config (names are humanized), sorting by column, custom admin.user collections.
- Deleting records.

## Done when

- [x] Adapter and content logic with tests on a recorded Payload
- [x] MCP tool with short answer
- [x] Screen with loading, empty and error states; Content in the sidebar between Blog and Pakketten
- [x] Docs page `docs/screens/content.md`
