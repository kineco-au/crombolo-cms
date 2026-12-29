# 1041 — What is only in the recycle bin doesn’t stop a change from another site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 430, 604

## Story

As somebody who takes one site’s changes on another, I want a change to go through whatever the second site’s recycle bin holds, so that it can always take what the first has published.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with SQLite and editing locked on the second site. Not yet reproduced here.

A deletion for good on the first site arrives in the second’s recycle bin, as a change destroys nothing (`430`), and emptying a bin is told to nobody. What is left in that bin then stops later changes:

- **A type whose items are all gone from the first** can’t be removed: *was removed but 2 document(s) of it exist; keep it, or retire it once they have gone* (`packages/schema/src/sync.ts`).
- **A picture only a page deleted for good had used** can’t be: *is still used here, so it is not deleted* (`stillUsed` in `packages/server/src/change-transfer.ts`).

With editing locked there, nobody can empty its bin, so neither this change nor any later one that needs it can go through.

**Decided by what is there already:** nothing more is destroyed. A type can be set aside while its items are in the bin, as when one change removes both (`604`). Carrying deletions for good was the other way, and goes against `430`.

**Steps,** as they were played. Each workspace is published on the first site, then carried, and nothing else changes the second:

- **A type:** w1 makes an element type for the Library, and w2 an item of it. w3 bins the item, then `DELETE /recycle-bin/element/{id}` in Main; `DELETE /element/{id}` in a workspace does the same. w4 deletes the type and is published with `type-retired`. The second site refuses w4.
- **A use:** w1 makes a picture, and w2 a page that picks it. w3 bins the page, then `DELETE /recycle-bin/document/{id}` in Main. w4 bins the picture and is published with `page-deleted`. The second site refuses w4.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A change from another site that removes a type goes through where the only items of it here are in the recycle bin. The type is set aside, its items stay in the bin, and the preview names them.
- [x] One that deletes an item goes through where only what is in the recycle bin uses it.
- [x] An item is never restored with no type: the back office, the command line and the API refuse it, naming the type and how to have it back. What else it used that is in the recycle bin is said by `crombolo recycle-bin list` and `restore`; the back office saying it needs a dialog of its own, which is `1057`.
- [x] An item or a use out of the bin, in a draft or in an open workspace, still stops it, named.
- [x] The same by `crombolo changes stage`, and for a whole site or edits since a date sent as a change.
- [x] Undone, the type and what was deleted are back as they were.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **A type** is kept by what is made of it, but for what the change deletes (story `604`). What is in the recycle bin doesn't keep it, by `1026`'s rule (`itemsStaying` and `itemsWaiting`), which took the place of one of this story's own.
- **What stays in the bin is named** where the change arrives, in `changes stage --dry-run`, and in the publish view (`waitsTold` in `openable.ts`), to those who may open it.
- **An item's uses** (`usersOf` in `change-transfer.ts`) leave out what is in the bin, take in what is in other open workspaces, and are named in the conflict.
- **Coming out of the bin** (`whyNotOutOfBin` in `packages/data/src/repositories/binned-types.ts`, shared with `1026`): a restore, a move out of the bin in Main or a workspace, a publish that does so, and an undo are refused while the type of the item, or of something below it, is gone. An undo that brings the type back too asks once both are back.
- **Undoing a replace** takes its pages out of the bin before the files, and so the types, are back. `askOfRevert` tries the definitions first and gives `revertRun` the types there will be, and an item of any other is refused up front as `type-gone`. `tests/revert-puts-types-back.test.ts` has it by the command line and the hosted route.
- **`crombolo recycle-bin list` and `restore`** say what an item would come back without, as `lacks` in the JSON. No command was added.

**In the back office,** restoring an item whose type is gone says why, and the item stays in the bin. What it used isn't said there before it is restored: the dialog is Umbraco's own, and saying more needs a screen of ours. That is for a decision.

No operation was added, so the pairs of `938` stay as they are.
