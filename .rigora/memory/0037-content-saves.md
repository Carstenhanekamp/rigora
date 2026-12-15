# 0037 Content saves simple fields only, keeps a record's draft status, never deletes

Date: 2026-12-15

## Choice
The Content form edits text, textarea, number, checkbox, select (one value), date and email. Other field types show read only with *Open in Payload*. *Opslaan* sends only the changed values, after the sidecar checks each against its field type, and refuses when `updatedAt` changed since the record was read. A record that is a draft is saved as a new draft version; a published record is saved live, as Payload's own *Save* does. A new record is a draft when the collection has drafts. There is no delete button.

## Options
- A full Payload form (rich text, relationships, arrays): a second admin to maintain; Payload's admin does it better.
- Always save as a draft: on a production CMS without a publish button that looks like a save that does nothing.
- Keep the record's status (chosen): what the user sees is what Payload's admin would do.
