# 1015 — What is copied or put back in Main is a change like any other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a copy, or an earlier version put back, listed among the changes, so that I can undo it.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

- **Copied** in Main, a page is in no change (`SAVES` in `packages/server/src/content-events.ts` lacks `copied`; by reading, `rolledBack` too).
- **Media restored from the recycle bin in Main** is in no change either, so a site that takes this one’s changes never gets it back. Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with media folders: `PUT /recycle-bin/media/{id}/restore` answers 200 and nothing new is listed to pass on. A page’s is recorded (`restored` in `placeInChange`, `content-events.ts`). Library items and folders were not tried. Not yet reproduced here.
- **Binned by hand in Main and undone,** a page goes last among its siblings, though `docs/changes.md` says it goes back to its place (`content-events.ts`, about 253). One of the sequences of `934` fails on it.

**Deleted too,** found by the sequences run for `1021`, 2026-12-29: a page deleted by hand in Main while a workspace moves one in beside it goes last when that is undone. Kept as *deleted beside what a workspace moves, then undone*, on the waiting list.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A copy, with those below it, and a version put back are each a change that names who made it and can be undone, for pages, media and Library items.
- [x] Media, a media folder, a Library item or a Library folder restored in Main is a finished change: announced once, carried to another site with its file, its place and what is below it, and undone like others.
- [x] A test fails for any write to an item of Main that is in no change.
- [x] What was binned by hand goes back to its place when that is undone.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** `tests/put-back-in-main.test.ts`: each fault as told, and Library items and folders like media. Only the restore of a page was right.

**What is recorded.** `packages/server/src/content-events.ts` takes a copy, a version put back and a restore into a change of whoever did it, for pages, media and the Library. `broughtBy` (`packages/data/src/repositories/changes.ts`) records what came with it, and `cameOut` what a branch out of the bin held.
A draft (a copy, or a page or Library item put back) stays in the person's open change. A version of a media item put back and all that is restored finish it, announced once.

**Undone.** What was restored goes back to the bin, and what was copied goes there. `holdsMore` (`packages/server/src/change-undo.ts`) refuses it where something was put in one since, as that would go too. `undoInTheWay` refuses it too where something was moved out since: a move of media or in the Library is in no change, so nothing else says so. `placeBack` puts a page back where it was, before what took its place since: the bin keeps `sortOrder` with it.

**On another site.** What came out of the bin is marked `restored` in the bundle, and carries its files: a site that had deleted it makes it again. A Library folder comes out whole (`packages/transfer/src/revert.ts`).

**Any write in no change.** The rule `recorded` in `tests/support/operation-rules.ts` is asked after each operation in Main of the pairs and the sequences. `NOT_RECORDED` and `unrecorded` in `tests/support/operations.ts` are the one list of what may be in none, with why.
A version put back is not an operation there: it needs a version older than the site the pairs begin with has, so `tests/put-back-in-main.test.ts` alone holds it.

**Left as it was, for the maintainer.** `docs/changes.md` says that media made, changed, moved or put in order by hand, and the Library's items and folders made, changed, moved or published by hand, are in no change. The criteria name copies, versions and restores, so those alone are new. Media deleted for good waits for `943`.
An empty Library folder deleted without the bin (by the Management API only) is in none either.

The undo of an undo in the Library, on the waiting list for `1017`, passes with this and is off it.

**Found by the sequences.** The undo of a Library folder's restore couldn't be undone: it named the folders in it outermost first, and they are put back in the opposite order. And undoing a restore put in the bin what had been moved out of it since. Both are mended, and kept in `tests/support/operation-sequences-kept.ts` with three more, whose expectations were wrong and not the site.

**Still open.** A page deleted in Main, and put back after a workspace has published another order of what was beside it, goes back by its number. The sequences expect it one place later (`Main: delete Target` between a workspace's `sort Target` and its publish). With the others in another order, neither is its old place.

**Runs,** 2026-12-29: `tests/put-back-in-main.test.ts`, the rules, the pairs in Main, the undos and the content events, on SQLite and Postgres.
