# 1059 — An undo puts an item back in its order after a later sort

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017

## Story

As an editor, I want undoing a deletion to put the page back where it stood among the others, so that undoing doesn't quietly change the order of a menu.

## Context

Found by the sequences of `938` on the branch of `1050`, 2026-12-29, on SQLite. Both fail the same way with the product code from before that branch.

Two sequences end with an item back in the wrong order, for pages and not for media:

- **Seed 351938555:** `one workspace: delete Down`, `Main: delete Never`, `one workspace: go live`, `Main: sort Below`, `Main: undo step 2`. Never comes back before Below; the rule expects it after.
- **Seed 351939881:** `Main: bin Down`, `another: sort Below`, `another: go live`, `Main: undo step 1`. Down comes back before Below; the rule expects it after.

Not traced. `packages/server/src/change-undo.ts`, where it uses `backTo.sortOrder`, is the place to start. Not yet settled either: whether the product or the test's rule is wrong. Pages and media differ, so one of them is.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What the order is after an undo that follows a later sort is written down in `docs/changes.md`, the same for pages, media and Library items.
- [x] Both sequences are kept by name and pass, in Main and with the sort published from a workspace.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The rule of the test was wrong for both sequences.** The later sort gives Below the number that the page put back had. An undo in Main puts the page at its own number and Below after it, on purpose (`placeBack`). The rule put two of one number in the order they were made (`first`, in `tests/support/operation-rules.ts`, mends it).
Media passed as media binned or deleted by hand is in no change, so there was nothing to undo; binned by a publish, it goes the same way as pages.

**The site was wrong on the other two ways to undo.** `tests/undo-order-after-sort.test.ts` takes a page or media item away by a bin, a deletion or a move, sorts the rest in Main or a workspace, and undoes it in each way. Undone in a workspace, or by `crombolo site revert`, the item went after what has its number.
Now one rule decides for all three: `givingWay` and `sortedBack` (`packages/transfer/src/order.ts`), used by `placesInOrder` (`revert.ts`), and by `placeBack` and `backInPlace` (`packages/server/src/change-undo.ts`).

**Kept** as *deleted, another put in its place in the order, then undone*, *binned, another put in its place by a publish, then undone* and *binned by a publish, another put in its place, then undone*.

**Operations of `938`:** none is new.

**Runs,** 2026-12-29: its own tests, the kept sequences and the undo, revert, replace and workspace files on SQLite and Postgres; the pairs all on SQLite, and those of a workspace, and of pages and the Library across, on Postgres. Five minutes of sequences on each found nothing of this story's.
