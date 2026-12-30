# 1130 — What is typed in a field given another editor is kept once Main has that editor too

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 975

## Story

As an editor, I want what I typed in a workspace to stay when Main makes the same change to its field, so that my work is published and not dropped without a word.

## Context

A review of 0.117.0 on 2026-12-30 read this from the code, and the tests then showed it.

A workspace that gives a field another editor keeps what is typed in it under its own copy of the field (`975`). Once Main's field had that editor too, the workspace read Main's field again, and what was under its copy was left behind.

1. A workspace makes a text field a number, and 9 is typed in it on a page. Main has “5” there.
2. Main's field becomes a number: in Main, by another workspace's publish, or as the workspace's own types go in when it is published after another in one go.
3. The workspace showed 5, and its publish left 5 in Main. Nothing was said.

## Acceptance criteria

- [x] A test shows the fault first, committed failing. — `tests/field-editor-in-two-places.test.ts`: 5 where 9 was typed, for pages, media and Library items.
- [x] Two workspaces published in one go keep what the second typed. — “published after another workspace, in one go”.
- [x] So does a workspace published after another, or Main, made the same change, by the data type's editor or by another data type. — The next tests there.
- [x] Main's field changed back again leaves it as it was typed; a language it wasn't typed in shows Main's; a field emptied there stays empty. — The last tests of that story.
- [x] A field of a block is kept too. It was before: its value is in the block, which says what editor wrote it.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes. — `docs/schema-as-code.md`, “A field given another editor”.

## Implementation

`recastFields` (`packages/data/src/repositories/recast-fields.ts`), which converts what items hold as Main's fields change, ends by moving what each workspace holds under a copy that was kept otherwise than Main's and no longer is (`copiesToMains`) to Main's field. It is in the transaction of the change, so a workspace planned after it in the same publish finds it.
