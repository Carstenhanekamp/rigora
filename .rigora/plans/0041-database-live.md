---
status: approved
step: done
branch: feat/database-live
---

# Plan 0041: Database live

Approved by the lead as part of building the designed boards (board Database: the live part).

## Goal

The Database screen gets the live part of its board: a *Productie / Staging* switch, row counts on the cards and in the detail, and *Voorbeeldrijen* (five rows) in the detail.

## Data

- No database connection and no database credentials (decision 0058). Live data only for Payload collections, through the Content screen's REST connection: the same places (`content.targets`), the same login per place in the keychain bound to its address, the same *Adres vertrouwen* rule, the same hosted-address checks and the same verified-session cache in the adapter (decision 0036).
- **Counts**: `content.get`, as Content uses it (`/api/access`, then `limit=1&depth=0` per collection). Asked only after the diagram is on screen; kept a minute per project, place and address in the screen.
- **Sample rows**: new sidecar call `content.sample` → `readSample` in `packages/mcp/src/content.ts`: `readRecords` with `limit: 5`, so only the title field and up to three simple fields the index knows, never `hidden` fields, and only those fields leave the sidecar. Auth collections (`auth`, or slug `users`) are refused in the sidecar; the screen shows only their count.
- Every call carries the address the login was given for; the sidecar refuses when Hosting now names another, and the screen then reloads the places so the login is asked for the new address. Tickets drop late answers after a switch.
- Shared with Content (not copied): `apps/desktop/src/payloadPlace.ts` with the places' labels, keychain name, trust list, stored-login read and the chosen place, so *Inloggen* opens Content on the same place.
- `DataTable.auth` marks Payload auth collections in the model.
- Read only. No writes.

## MCP

Unchanged. `rigora_get_db_schema` reads the code only and stays fast and offline; counts per collection are already in `rigora_content` (dev server). Adding them would duplicate that tool and put network calls in a schema answer.

## Out of scope

- Counts and rows for Prisma models and globals.
- A login form on the Database screen (*Inloggen* goes to Content).

## Done when

- [x] `readSample` with tests on a recorded Payload (five rows, hidden fields left out, auth collection refused, changed address refused)
- [x] Screen: switch, counts on cards and in the detail, Voorbeeldrijen with loading, empty, login and offline states
- [x] Docs page updated
