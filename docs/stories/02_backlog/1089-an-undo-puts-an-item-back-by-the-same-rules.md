# 1089 — An undo puts an item back by the same rules

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088, 1119

## Story

As an editor, I want an undo to put each thing back where it was by the rules a publish goes by, so that the two never disagree about where something belongs.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 17 stories of 0.117.0 are faults of an undo, most of them an item put back in the wrong place, order or state (`1023`, `1053`, `1054`, `1059`, `1060`, `1070`, `1071`, `1084`).

Read in the code of the 0.118.0 branch, nothing run. `change-undo.ts` is 1,877 lines, `change-undo-below.ts` 290 and `packages/transfer/src/revert.ts` 2,067.

**Where an undo decides a place today**

- `change-undo.ts`: `readUndo` reads where each item was and is (`cameFrom`, `backTo`, `wasInBin`, `besideOthers`). `undoInTheWay` says what stops it. `placeBack`, `backInPlace`, `sortBack`, `placesBack` and `undoInWorkspace` write it.
- `revert.ts`: `folderPlace`, `checkRevert` (its `heldInBin`, `moves` and `stays`), `placesInOrder`, `ordersPutBack`, `comingOut`, `movedBack`, `aloneInBin`, `cameOutAlone`, `aloneBefore` and `binnedAgain`.
- `change-undo-below.ts` says what comes back and why not (`Why`, `whatComesBack`, `leftSaid`). It has little about places.

**Two things this story said before are wrong:**

- *That the two undos share only `order.ts`.* A change undone in Main goes through `revertRun`, and `undoInTheWay` asks `checkRevert` whichever way the undo is done. `givingWay` is in `packages/data/src/child-order.ts` already, and the publish uses it too.
- *That `placesBack` has no caller after `1119`.* An administrator's undo at once stays for a change that holds something no workspace holds (`cannotHold`: a member type, a workflow), as the maintainer decided 2026-12-30. So `placesBack`, and `revertRun` called from `changes-api.ts`, stay, and that path is tried as the others are.

**What is written more than once:** an item back at its own number, three times (`placeBack`, `placesInOrder`, `backInPlace`); an order put back, twice (`sortBack`, `ordersPutBack`). They differ in one thing people see: where the order was changed since, the undo of an import leaves it and says nothing, and the undo of a change is refused. That difference is left as it is here, and is a decision in `1102`.

## What it waits for

`1088`, for `packages/data/src/places/`, and `1119`, for what is left of an undo in Main. `1087`'s second table has the rows for an undo. Steps 2 and 3 are firm in shape. Step 1 and the list of functions in steps 4 and 5 wait for both.

## To decide

Nothing. What an undo refuses, and in which words, stays.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Once `1088` and `1119` are in, read the three files again.** Correct the lists above, and take out what has no caller. `placesBack` is expected to stay.
2. **Test first.** In `tests/places.test.ts`, a case by name for each undo row of `1087`'s second table. They fail, as there is nothing to ask yet.
3. **`packages/data/src/places/undo.ts`:** `placeAfterUndo(before, left, now)`, from where the item was, where the change left it, and where it is now. It is `merge` with the change's undo as one side and what was done since as the other, and answers a place, *stays*, or what is in the way. It reads no database. A second function, `orderAfterUndo(before, left, now)`, gives a parent's order, and is told whether an order made since is kept or is in the way.
4. **The undo of a change asks it:** `placeBack`, `backInPlace` and `sortBack` first, then `undoInWorkspace`, `placesBack` and the part of `undoInTheWay` about places. Reading and writing stay in the order they have. `Why` and its words stay.
5. **The undo of an import asks it:** `placesInOrder` and `ordersPutBack`, then `movedBack`, `comingOut` and `folderPlace`. `aloneInBin`, `cameOutAlone`, `aloneBefore` and `binnedAgain` serve only what 0.117.0 recorded, since the recycle bin is a list (`1150`). They move to a file of their own that says so, and are not rewritten.
6. **`sortedBack`, `inTheirPlaces`, `reordered` and `placedIn`** move from `packages/transfer/src/order.ts` to `places/`, beside what `child-order.ts` has become.

Each step is a commit that passes alone. A fault met on the way gets a test skipped with a story's number, and is not mended here.

**Which tests hold it as it is:** `undo*.test.ts`, `change-undo*.test.ts`, `workspace-undo*.test.ts`, `content-revert.test.ts`, `import-order.test.ts`, `revert-cut-short.test.ts` and the kept sequences. What none of them holds is the undo at once with a page moved beside a member type: a test is added before step 4.

**What is risky.** The order of writing: what an item goes into has to be back first (`parentsBackFirst`). It stays where it is, and only the place is asked for. And changes recorded before the upgrade: they keep places in the shape they have now, and the function is given that.

**Several servers and an upgrade.** Nothing is stored differently, so neither is affected.

**Size:** M, as it says. `1102` and `1103` go on to change the same functions, so they come after.

## Acceptance criteria

- [ ] The cases for the undo rows of `1087` are in `tests/places.test.ts`, and failed first.
- [ ] Where an undo puts an item back (its parent, its order, the recycle bin) is asked of `packages/data/src/places/`, in Main and in a workspace, for a change and an import, for pages, media and the Library. What it decides is a function of what was read, with a table of cases.
- [ ] The undo at once that `1119` leaves to administrators puts pages back in the same places as the undo in a workspace, shown by one test that does both.
- [ ] What an undo can't put back is said in the words it is said in now, and an order changed since is dealt with as it is now by each undo.
- [ ] The tests named above and the kept sequences of the stories above pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] A change and an import recorded by 0.117.0 are undone to the same end after the upgrade, on the lived-in site of `954`. There is no migration.
- [ ] The three files are shorter together than at 0.117.0, with the figures here, and no function of 150 lines or more has grown.
- [ ] `docs/places.md` names the function for the undo rows, and `docs/changes.md` says where a place is decided.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`. Nothing people see changes, so the release notes don't name it.
