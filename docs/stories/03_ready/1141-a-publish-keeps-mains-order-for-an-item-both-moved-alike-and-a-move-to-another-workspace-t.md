# 1141 — A publish keeps Main’s order for an item both moved alike, and a move to another workspace takes the moves into it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace, I want what Main and the workspace agree on left as Main has it, and nothing dropped unsaid.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. All three were so in 0.116.0, and lose no content.

1. A workspace moves Y into B; Main moves Y into B too and sorts it first. Publishing repeats the move, and `move` always gives the last place (`packages/data/src/repositories/documents.ts`), so Y ends last in B, unsaid. Story 1071 mended this for orders only.
2. A workspace makes page P and moves Main's page Z under it. *Move* P to another workspace: Z's move is dropped from the first and not taken to the second (`stillNamed` and `hasPagesBelow` in `packages/server/src/workspace-copy.ts` look at `parent_id` only). Z going back when P is deleted is on purpose (606); nothing says a *Move* should do it.
3. A workspace sorts the items below A, and Main bins one of them. The publish is refused, “is in the recycle bin in Main”, though the workspace changed nothing else of that item. Since 1071 an item Main moved away is left out of the order and the rest published. **A decision:** leave the binned item out of the order as well, or keep refusing.

## Plan

**In the code today.** All three hold as read; none has been run.

1. `planPending` lets a move through where Main has the item there already. `moveTo` (`workspace-merge-run.ts`) then calls `move`, which gives the last place.
2. `hasPagesBelow` and `stillNamed` (`workspace-copy.ts`) ask only which nodes have the page as parent. A waiting move into it is a row, so *Move* goes ahead and the row is dropped with the page.
3. `planFor` marks an ordered item in Main's bin as `binned`, and `planPending` refuses the whole publish. `reorder` already leaves out an item whose parent has changed.

**What is changed**

1. In the apply loop's `move`: where the item isn't in the bin, is below the target already and the row has no `sortOrder`, don't call `moveTo`. Its name (`nameWhere`) and `misplaced` are still done. Nothing moved, so no event and no entry in the change. `move` itself stays: a person's move goes last.
2. Refuse, the smaller of the two the criterion allows. `hasPagesBelow` gives the items below, those of waiting moves too (`placesIn(…).given`), and the sentence names them through `namesTold`: *“P” has pages below it, so it can only be copied: “Z”.* `stillNamed` asks the same, so a page that is only taken along stays too.
3. `planFor` no longer counts an order as `binned`, and `reorder` passes over what is in the bin.

**Decided by the maintainer, 2026-12-30:** an item the workspace only put in order, and Main has binned since, is left out of the order and stays in the bin, and the rest is published, as for one Main moved away (`1071`). One the workspace changed in any other way is refused or asked about as now.

**Tests, failing first,** on both databases: `tests/workspace-same-move.test.ts` (1 and 3) and `tests/workspace-copy.test.ts` (2), for pages, media and the Library where they have it. Kept sequences for 1 and 3 in `operation-sequences-kept.ts`. A move to another workspace is no operation of `938`: 2 has its own test, and the story says so.

**What may break.** `1027`'s note on two orders counts items still there: leave a binned one out of it. No row changes, so open workspaces and an upgrade are not affected.

**Shares** the apply loop with `1088`: before it. Its answers are rows of `1087`.

**Size:** S to M; left at M for the tests.

## Acceptance criteria

- [ ] A test shows each first.
- [ ] An item the workspace and Main both moved to one place keeps the place among its siblings that Main gave it.
- [ ] Moving a made page to another workspace takes with it the moves of other items into it, or refuses and says which items are in the way.
- [ ] A workspace that sorted items of which Main has binned one since is published, the rest in the workspace's order and the binned one still in the bin. Where the workspace changed that item too, it is asked about as before.
- [ ] Main’s and the workspace’s same move, and the order with a binned item, join the pairs and sequences of `938`; *Move* to another workspace is no operation there, and has a test of its own. No new `crombolo` command.
- [ ] Release notes.
