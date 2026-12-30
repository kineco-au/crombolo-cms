# 1089 — An undo puts an item back by the same rules

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088, 1119

## Story

As an editor, I want an undo to put each thing back where it was by the rules a publish goes by, so that the two never disagree about where something belongs.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 17 stories of 0.117.0 are faults of an undo, most of them an item put back in the wrong place, order or state (`1023`, `1053`, `1054`, `1059`, `1060`, `1070`, `1071`, `1084`). Where an undo puts an item back is worked out in `change-undo.ts`, `change-undo-below.ts` and `packages/transfer/src/revert.ts`, 4,265 lines that took 58 commits in 0.117.0.

## Plan

How sure: fairly. It rests on what the module of `1088` looks like and on what `1119` leaves of an undo in Main.

**In the code today**

- The places are in `change-undo.ts` (`placeBack`, `backInPlace`, `sortBack`, `placesBack`, `undoInWorkspace`) and in `revert.ts` (`folderPlace`, `placesInOrder`, `ordersPutBack`, `comingOut`, `movedBack`, `aloneInBin`, `cameOutAlone`, `binnedAgain`). `change-undo-below.ts` says what comes back and why not, and has little about places.
- They are two undos, of a change and of an import. They share only `packages/transfer/src/order.ts` (`sortedBack`, `givingWay`, `inTheirPlaces`).
- `1119` ends the administrator's undo at once. An undo of a change is then written into a workspace only, and `placesBack`, which writes to Main, should have no caller left. “In Main and in a workspace” below then means an import's undo and a change's.

**What is changed, in order**

Since `1150`, `aloneInBin`, `binnedAgain` and `backInBin` are needed only for changes and imports recorded by 0.117.0.

1. Take out what `1119` left without a caller.
2. The module of `1088` gets one more question: where an item goes back to, from where it was, where the change left it and where it is now. It is `merge` with the change as one side and what was done since as the other.
3. `backInPlace` and `sortBack` ask it, then `revert.ts`'s functions above. The reasons in `Why` and their words stay.
4. `sortedBack` and `givingWay` move beside `child-order.ts`'s successor.

**Tests.** A case by name for each undo row of `1087`'s second table, in `tests/places.test.ts`, failing first. Then the kept sequences of the stories above, on both databases. A change and an import recorded on 0.117.0, undone after the upgrade, on the lived-in site of `954`.

**What may break.** An undo of a change made before the upgrade: a change keeps places in the shape it has now, and the module is given that. Nothing is written differently, so several servers are not affected.

**Goes after** `1088` and `1119`. `1102` and `1103` (0.119.0) go on to change the same functions.

**Size:** M.

## Acceptance criteria

- [ ] Where an undo puts an item back (its parent, its order, the recycle bin, live or not) is asked of the module of `1088`, in Main and in a workspace, for pages, media and the Library.
- [ ] What an undo can't put back is said in the words it is said in now.
- [ ] The kept sequences of the stories named above pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] A change made before the upgrade is undone to the same end after it: what a change keeps is as it was, with no migration.
- [ ] The three files are shorter than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
