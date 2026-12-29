# 1070 — An undo puts an item back in its order beside a copy made since

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1059

## Story

As an editor, I want an undo to put a page back where it was among the others though somebody has copied a page there since, so that the order of a menu doesn't change by itself.

## Context

Found by the sequences of `938` on the branch of `943`, 2026-12-30: Postgres, seed 501216999. It happens on SQLite too, 3 times of 3.

In Main: `move Target`, `undo step 1`, `copy Within`, `undo step 2`. Target comes back after the copy, where it stood before it. Without the copy it comes back rightly. The cause isn't found; `1059` mended the same after a later sort (`givingWay` in `packages/transfer/src/order.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The sequence is kept by name, committed failing first, and it is settled whether the product or the rule is wrong.
- [x] Target is back before what was put after it since, for pages, media and the Library, from the back office, `crombolo revert` and in a workspace alike.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938, and no command is needed. The docs say it where they describe it, with tests on SQLite and Postgres and release notes.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The site was wrong, and not only beside a copy.** The same happens after a move, for media too. It is older than the branch it was found on: on `main` at `dd8cb3038`, without `943` and the rest of that branch, the sequence and the tests below fail the same way.

**The cause.** A move keeps the number of the item in the order where it *was*, and not where it *went*. What an undo in Main records of itself is the move turned round, so where the item was had no number, and undoing the undo put it last. With nothing put there since, last is right, which is why it passed.

**The fix.** `placesBack` (`packages/server/src/change-undo.ts`) records the number the item has as the undo takes it away. `givingWay` (`1059`) then does the rest. An undo published from a workspace, and one by `crombolo site revert`, kept the number already.
An undo made before this release has none, so undoing it puts the item last, as before.

**The tests,** in `tests/undo-order-after-sort.test.ts`: an item moved there or restored there, undone, another moved there, and that undone, for pages and media, each undo in Main, in a workspace and by `crombolo site revert`. What the last did is undone by it alone, so those pairs with another way are left out.
9 of them failed first on SQLite, all where the first undo was in Main. The back office and `crombolo revert` both ask for the undo in Main or in a workspace, by the same route.

**The Library** is listed by name (`1059`), so there is no order to put back.

**Kept** as *moved, undone, another copied there, then that undone* and *moved by a publish, undone, another moved there, then that undone*. **Operations of `938`:** none is new.
