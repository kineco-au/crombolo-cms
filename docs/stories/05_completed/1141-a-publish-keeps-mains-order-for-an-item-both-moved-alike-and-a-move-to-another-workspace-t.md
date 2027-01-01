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

- [x] A test shows each first.
- [x] An item the workspace and Main both moved to one place keeps the place among its siblings that Main gave it.
- [x] Moving a made page to another workspace takes with it the moves of other items into it, or refuses and says which items are in the way.
- [x] A workspace that sorted items of which Main has binned one since is published, the rest in the workspace's order and the binned one still in the bin. Where the workspace changed that item too, it is asked about as before.
- [x] Main’s and the workspace’s same move, and the order with a binned item, join the pairs and sequences of `938`; *Move* to another workspace is no operation there, and has a test of its own. No new `crombolo` command.
- [x] Release notes.

## Implementation

**What failed first,** on SQLite, `tests/workspace-same-move.test.ts` and `tests/workspace-copy.test.ts`:

1. An item both moved came last below its new parent, pages and media, also where the workspace had put it in order there: orders are done before moves, so the move undid the order. In the Library, which has no order, the publish said that it had moved.
2. *Move* of a page that others were moved into was done, and a page that only came along was taken from the first workspace too. Both dropped the moves.
3. The publish was refused, by the name of the item in the bin; with what they were all in binned, by the name of each.

**What is built**

- `workspace-merge-run.ts`: a waiting move to where Main has the item already is no move, so it has no event, isn't in the publish's `done` and isn't in the change. Its name and whether its type may be there are still looked at. Where it takes a free name because the workspace made another of its name there, the change has the item for that.
- `planFor` counts only a move as `binned`, and `reorder` passes over what is in the bin.
- `workspace-copy.ts`: `directlyBelow` gives what is below an item in a workspace, what is moved there with it. *Move* and what comes along both ask it.

**Choices**

- *Move* is refused, not widened to take the moves along: the smaller of the two the criterion allows. The sentence is as the one beside it for types, without quotation marks: *Offers has pages below it, so it can only be copied: About.* One the person may not open is counted, not named.
- The note on two orders (`1027`) already left out what is in the bin.

**Pairs and sequences (`938`):** three kept sequences, and the rules now hold an item both moved to the place Main gave it. *Move* to another workspace is no operation there; it has its own tests. One that waited for `1079`, *two moved into one, one of them in Main too*, no longer shows its fault and is kept as one that passes. No new command: `workspace publish` and `workspace copy --move` do as said.

**Found by a random run before 0.118.0, 2027-01-01** (seed 254964068). Where the workspace also gave the item a place in the order, the publish took it, but its change kept no order, so another site left the item where Main had put it. The change now keeps the order before and after, as for any item put in order. Kept sequences marked `(1141)` have it for pages and media, and its revert.
