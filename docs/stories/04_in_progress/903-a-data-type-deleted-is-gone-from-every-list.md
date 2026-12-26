# 903 — A type or data type that is deleted is gone from every list

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone who looks after a site's types, I want a data type nothing uses to go when I delete it, so that I am not stopped by a field I have already removed.

## Context

Found while building `892`, 2026-12-26. The maintainer asked for every bug found to be fixed in 0.116.0.

1. In Main: make a data type, a type with a field of it, save the type without the field, and delete the data type. The answer is a 500, *FOREIGN KEY constraint failed*: the removed field's
   kept values still need it.
2. In a workspace the same delete is published, and the data type stays in Main's lists.
3. From reading only: `types remove` followed by a sync leaves the data type in Main, as a sync never removes one.
4. Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite, schema files and `mainWorkspaceOnly: true`: a page type, a data type and a media type nothing is made of are deleted
   in a workspace, and the publish is accepted (*The type "…" is removed*) and answers `ok`. All three are still in Main, listed; a page of the page type can be made in a workspace opened after.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] A data type kept values still need is retired: it is in no list, picker or answer, in Main or in a workspace, and goes for good once nothing needs it.
- [x] A page type, element type, media type or member type whose removal is published goes from Main: from every list and picker, and nothing can be made of it. One with items keeps to what the
      person accepted, *its pages keep their values*, and is retired in the same way.
- [x] A publish never answers that it removed something that is still there: one test goes through every kind of definition a workspace can delete, publishes it, and looks in Main and in a new workspace.
- [x] One made again with the name or key of a retired one works, and so does undoing the delete.
- [x] One a type still uses is refused as today, naming the type.
- [x] `crombolo types remove` and a sync end the same way as the back office. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first:** `tests/types-gone.test.ts`, some thirty failures on the code before. All four are faults; the third, from reading only, is real: a sync after `types remove` left the data type in Main.
- **Cause:** retiring a type or data type marked its row, and nothing that lists, searches or picks looked at the mark. A data type's delete removed the row even where a removed field still named it.
- **Lists:** `NodeRepository` leaves out retired types and data types from children, siblings, search and counts. A folder holding only deleted ones can be deleted.
- **A data type** deleted in the back office goes at once, unless a field names it, removed or not, or a retired type lists by it; then it is retired. One a sync or a publish removes is always retired, its settings kept. Only `crombolo types purge` deletes retired ones, by `--older-than`, once nothing names them (`packages/data/src/repositories/retired.ts`).
- **A type** a publish or a sync removes stays retired until `crombolo types purge`, which now also takes away retired types nothing needs. Its items keep opening: they still find the type, and their fields' data types, by key.
- **Nothing is made of a deleted type:** pages, Library items, media and members are refused with the reason, where it was a 500 or was allowed. The system's own acts, such as an undo, are not.
- **Made again:** one with the alias, name or key of a retired one is that one brought back. It keeps the retired one's key, and the API answers with that key.
- **A sync** retires a data type with no file, unless it is built in or a type uses it, and names it. A publish leaves it to the sync, so both end the same way.
- **In use:** a data type a type lists its items by (its collection) could be deleted; it is now refused as a field's is, and the refusal names the types.
- **Other uses looked at:** a form's fields are a type's fields, and an extension's data types are files in the site, so both are covered. No data type's settings name another, and a site table's columns have kinds of their own. A workspace has its own copy of each data type, so a field only it has keeps working when Main’s is retired; its publish is refused, naming the missing file.
- No migration: `retired_at` was already there.
