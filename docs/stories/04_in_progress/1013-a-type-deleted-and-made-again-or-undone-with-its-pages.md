# 1013 — A type deleted and made again, or undone with its pages

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 972

## Story

As a developer, I want to delete a type and make it again under its name, so that changing my mind isn’t a server error.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

- **Made again in the same workspace, 500:** the name is let go of in Main alone (`packages/data/src/repositories/content-types.ts`, `#freeAlias`).
- **Undoing a change that made a type and a page of it** deletes the type and only bins the page, which can then be restored with its type gone. A workspace refuses the same undo.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A type or data type of any kind deleted in a workspace can be made again there by its name, and publishes.
- [x] Undoing a change never leaves an item, in the bin or out of it, whose type is gone, and says what it does with each.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/type-made-again.test.ts`, committed failing: 11 of 15 failed on SQLite. A page, block or media type made again, as the same kind or another, was a 500 for the name; a data type was made, but by its name the workspace found the deleted one. The undo sent the pages to the bin and took their type away.
- **Made again** (`packages/data/src/repositories/content-types.ts`): the workspace’s copy of a deleted type stays, as it hides Main’s, and kept the name. `retiredByAlias` now finds it, so one of the same kind made again is that type, with its key, as 903 has it in Main. Where another kind takes the name, the copy lets go of it (`#freeCopyAlias`). While items or blocks are still made of it, that is refused, as in Main.
- **Published:** a sync saved page types before it retired media types, so one that turned into the other met its own name. The one that goes is now retired first (`packages/schema/src/sync.ts`). A prepared release can’t do that, so it is refused with a reason where it was an error.
- **Undone** (`packages/server/src/change-undo.ts`): `markForGood` finds what the change made of a type it made too, and all it made below that. The undo bins them as before and then deletes them, so its change keeps each whole and can be undone. The same goes for an undo put in a workspace.
- **Decided by the maintainer, 2026-12-29 (option A):** the items are deleted with their type, and undoing the undo brings all of it back. The other way was to keep them in the bin, not to be restored until the type is back. This replaces what `608` had, which left them in the bin. Nothing the change did not make is deleted: another item of the type still refuses the undo.
- **A type is told by its key,** so undoing a rename no longer counts as the type going.
- **Runs.** On SQLite, the story’s own tests, every pair of operations (2,974 tests) and six integration files (65). On Postgres, the story’s own tests with those round them (277) and the pairs of types (670). All pass.
