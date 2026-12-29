# 1053 — Undoing a restore of a Library folder leaves what was moved out of it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1015, 1018

## Story

As an editor, I want an undo to touch only what it is undoing, so that an item I moved elsewhere since isn’t put in the recycle bin.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`: Library, seed 244841080.

`Main: bin Above`, `Main: undo step 1`, `Main: move Before`, `Main: undo step 2`. What was moved out since is binned by itself.

## Acceptance criteria

- [x] A test shows the fault as it was found. It passed from the start: `1015`, `1018` and `1023` had mended it together before this was picked up.
- [x] The undo leaves what was moved out where it is, or is refused naming it, as an undo of a restore is for pages and media.
- [x] It is kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**It no longer fails.** Replayed on `main` with `1015`, `1018` and `1023` together, the last step is refused, naming the item, and nothing is moved: *Something it changed was changed again since.* What fixed it is `movedOut` in `packages/server/src/change-undo.ts` (`1023`), which reads who moved what out of the folder
since. The branch of `1015`, where it was found, hadn't got that. The same with a Library item, and after a restore by hand, is refused too. A page's move is a change of its own, so there the undo names that change. Media changed by hand in Main makes no change, so there is nothing to undo.

**The rule is said twice, and told once.** `undoInTheWay` finds what was moved out of a folder by what the undo names (`movedOut`), and what was moved out of a restored branch by what the restore says came with it (`along`). Neither covers the other: an undo's own change has no `along`, and a restore names only the top one.
Where both find one item it is listed once. The one step of `packages/transfer/src/revert.ts` that was in both branches is there once.

**Kept** as *taken out of the bin by an undo, something in it moved out, then the undo undone*, for pages and the Library. It passed from the start, so no failing test was committed. `docs/changes.md`, "Reverting", says it already.

**Runs,** 2026-12-29: its kept sequences on SQLite and Postgres, with the undo files on both.

Nothing changed for people running a site, so there is no release note.
