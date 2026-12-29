# 1065 — What is below an item in the bin stays with it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1060

## Story

As an editor, I want what went to the recycle bin with an item to stay with it there, so that a later step doesn't bring it back or tuck it into something else.

## Context

Found by the sequences of `938` on the branch of `1060`, 2026-12-29. Each was replayed on SQLite, and is the same with the code before that branch. None is traced to a line.

- **Pages and media:** `one workspace: bin Item`, `one workspace: move Item`, `Main: bin Item`, `one workspace: move Item`, then the workspace is published. What is below Item comes out of Main's bin, where the rule expects it to stay.
- **Library:** `Main: bin Item`, `Main: bin Newer`, `Main: undo step 1`, `Main: undo step 3`. Newer goes back to the bin inside Item, not by itself at the top.
- **Pages:** `Main: make Members`, `Main: bin what step 1 made`, `one workspace: copy what step 1 made`. The copy is for the group Friends only, where the rule expects anyone. `1010` made a copy for the people its page is for, so this may be the test's rule.

For each it is settled first whether the product or the rule is wrong.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The three are kept by name among the sequences and pass, and the docs say what happens in each.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The failing test** is three kept sequences at the end of `tests/support/operation-sequences-kept.ts`, run for each tree they are of: 185 passed and 4 failed on SQLite. One was the product, two were the rule.

- **Moved out of the bin again by a workspace: the rule.** Published without the second move, the workspace is refused (*is in the recycle bin in Main*). The second move is made of an item in Main’s bin, so it takes it out, and a branch comes out whole (`935`).
  The rule kept what is below as the workspace had it when it moved the item first. It now takes Main’s side of them again at each move (`tests/support/operation-sequences.ts`). `docs/workspaces.md` says what happens.
- **Moved to where it is already, after Main binned it: the rule** (seed 511965488, found by the sequences on this branch). Whoever moves it after Main binned it has said where it belongs, and nothing is lost by taking it out. The publish does; the rule read a move that changed no place as none.
  Kept as *moved there, binned in Main, then moved to where it is already*, for pages and media.
- **Undoing an undo in the Library: the product.** The first undo brings Newer back into Item, and nothing kept that it had been in the bin by itself. Undoing that then binned Item with Newer in it. `revertRun` now keeps where it was, in `places/` (`aloneInBin`, `cameOutAlone`), and the undo of the undo bins it by itself before the folder.
  A branch that was there by itself goes back whole. An undo recorded before this release keeps nothing of it, and works as before.
- **A copy from the bin: the rule.** `docs/permissions.md` says that the rule over where the page was counts there. `above()` in `tests/support/operations.ts` follows that now.

One more sequence is kept, of a folder with something in it that was in the bin by itself, undone twice.

A page or media item that was binned by itself stays in the bin when what it was in comes back, and is named; the Library brings it back with the folder. That was so before, and is left.
