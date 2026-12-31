# 1142 — A field given another editor in a workspace: values joined after an import, blocks in the workspace’s own fields, and a forced upgrade

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1130, 1131

## Story

As a developer who changes a field's editor, I want every stored value converted once, wherever it is kept.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. Three cases beside story 975 that the reviewer could not follow to the end, so each is to be shown or ruled out first. `1130` and `1131` mend the two that were followed through.

1. `valuesToMains` (`packages/data/src/repositories/workspace-twins.ts`) moves a workspace's rows onto Main's property where storage type and variation match, without comparing editors. Where the workspace gave the field another editor of the same storage type, those rows would then be converted a second time. Needs the same package imported into Main and a workspace.
2. `#holders` (`packages/data/src/repositories/recast-fields.ts`) is filled from Main's fields only, so a block in a field that only a workspace has isn't converted when Main changes a field of that block's type, and the publish takes it to Main in the old form.
3. `crombolo upgrade --force` leaves a value that can't be converted as it is. `docs/schema-as-code.md` says the field then reads empty: true where the new editor is stored in another column, not where both use one (formatted text made a text area), where a template would show the old JSON.

## Plan

**In the code today** (`packages/data/src/repositories`, read and not run). All three look real.

1. **Joined after an import.** `valuesToMains` compares storage and variation, not the editor. A workspace's value under its own copy of a field is what its editor keeps; moved to Main's field, `readInWorkspace` converts it again.
2. **Blocks in a field only the workspace has.** `Plan.of` looks for blocks in the fields it is given, and `recastFields` gives Main's. A block typed in such a field stays in the old form. The publish mends it only where the workspace has another editor than Main for some field (`anyApart`), so not here.
3. **Forced.** `recastFields` passes over a value it can't convert. Where both editors use one column, the old text is then read by the new editor.

**What is changed, in order**

1. `valuesToMains` leaves the fields the workspace keeps otherwise (`fieldsApart`) under its own copy, as `1130` does.
2. `recastFields` also goes through the block fields that only an open workspace has, where that workspace reads the block's type as Main has it. Where it has its own, the publish converts them (`1131`). A value that can't be converted stops the change, naming the item, as any does.
3. With `keepLost`, a value that is live or current and stays in the same column gets an empty row after it, as `recastAhead` writes one. The old row stays in the history and isn't shown.

**Tests,** failing first; a case that can't be shown is ruled out by its test, and the story says so. The first two in `tests/field-editor-in-two-places.test.ts`, the first with one package imported into Main and a workspace; the third in `tests/field-given-another-editor.test.ts`, formatted text made a text area, live, taken down and in a workspace. A change of editor in both joins `tests/support/operation-type-pairs.ts` and the mixed sequences. Both databases.

**What may break.** A value forced by 0.117.0 stays as it is; the notes say to clear it. No migration.

**Shares** nothing with the carry stories. After `1123`, there is no draft in Main to try.

**Size:** M.

## Acceptance criteria

- [x] A test for each shows it, or shows it can't happen; the story says which.
- [x] Each one shown is mended: values converted once, blocks in a workspace's own fields converted or the change refused naming them, and a forced upgrade leaving the field reading empty as the doc says.
- [x] No new `crombolo` command. A change of editor in a workspace beside one in Main joins the pairs and sequences of `938`.
- [x] Release notes.

The change of editor joins the pairs. The mixed sequences have operations on items only and none on a type, so there is nothing there for it to join.

## Implementation

**All three were shown** by a test that failed first.

1. **Joined.** A page, a media item and a Library item made in a workspace, then in Main under the same id: one of a list, `c`, typed there as tags, was read back as the one tag `["c"]`. Lines made tags came through unharmed, as the two are kept in the same form. Tried with an item made by its id and not with an import, as both go through `settleTwins`.
2. **Blocks in the workspace's own field.** Main's change went ahead over a block there that can't be converted, and the workspace was left with the old editor. One that can be was not lost: the workspace converted it when it next took Main's types in. Both are now part of Main's change.
3. **Forced.** Formatted text made a text area was shown as the JSON it was stored as, live, in a draft and in a workspace, and in a block it kept its old editor.

**What was built**

- `valuesToMains` leaves the fields `keptApart` names under the workspace's own copy.
- `Plan` also goes through the fields with blocks of each open workspace, but for the types' fields that workspace keeps otherwise than Main did.
- With `keepLost`, a lost value that is shown is written again as empty, after the old row. In a block only the field that is lost is emptied. Rows of the same value that come after it are written again too, as the last row is the one a version shows.
- What is done with each row is `rowWritten` in `packages/data/src/repositories/recast-decisions.ts`, tried in `tests/recast-decisions.test.ts`.

**In the pairs,** `another editor` is tried on a page's own field and on one it is built with, in each place and across. The rest of the kinds are converted by the same code.
