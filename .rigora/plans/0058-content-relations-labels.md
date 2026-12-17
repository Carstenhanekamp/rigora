---
status: approved
step: done
branch: feat/content-relations
---

# Plan 0058: Content: links between records, and the field labels of Payload

Goal: the form says what Payload's admin says ("Het verhaal", not "Story"), and links to other records are edited
here too.

## Steps

1. Index: `Field.label` from the collection file: a string, or of a translated label `nl`, else `en`, else the first.
   Index `SCHEMA` 11 → 12. The form, table header and save errors use it (`fieldLabel`), else the name as words.
2. A relationship to one collection (single or `hasMany`) is editable; its value is an id or a list of ids.
3. `content.choices`: records of a collection a relationship of the project points to, by its title field: 20 by
   search, or by ids to name the linked ones.
4. Screen: the linked records by name with *Weghalen*, and *Kiezen* / *Wijzigen* / *Toevoegen* with a search (the
   photo picker's list).
5. Tests, docs.

## Out of scope

Polymorphic relationships (more than one collection), creating a record from the picker, labels from functions or
constants.
