# 1164 — What is undone in a workspace leaves the other media as they are

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1163

## Story

As an editor, I want undoing one item in a workspace to leave everything else as I put it, so that the publish does what the workspace shows.

## Context

Found 2026-12-31 by random sequences on SQLite while building `1148`, and there before it. Neither is traced.

- **Seed 416646576,** media: in one workspace, bin *Below*, bin *Deep* within it, undo *Below*. *Deep* comes out of the bin. The seed 652161740 of `1163` looks like the same fault.
- **Seed 416646505,** media: in one workspace, sort *Before*, undo *Item*. The published order is wrong. `1159` mended undoing the item that was sorted; here another one is undone.

- **Read while building `1163`, not tried:** `packages/server/src/change-transfer.ts` drops a waiting deletion with `dropPending` where a later change staged in the same workspace brings the item back. Delete A, sort C, B, D, then stage a change that brings A back: A may land in the wrong place.

`1163` found that its own seed 652161740 was a fault in the tries and not in the site: *Deep* was in the bin with *Item* already. The first seed here may be the same.

## Plan

1. Try both on the code `1163` leaves. One that passes is kept as a sequence and closed here.
2. Trace what still fails, a test first, for media, pages and Library items. An item deleted by itself in the workspace stays deleted when what it is in is taken back.

## Acceptance criteria

- [x] Both seeds' steps pass and are kept sequences.
- [x] The same steps are tried for pages and Library items.
- [x] No new `crombolo` command and no operation added.
- [x] Release notes, if anything changed.

## Implementation

**Tried first, 2026-12-31, on the code `1163` left.**

1. **Seed 416646576** passes. It was the fault of the tries that `1163` mended: *Deep* was in the bin with *Below* already.
2. **Seed 416646505** passes too. What it did wrong was put right by `1159` and `1163`. With a second site it stops at a fault that is `1079`'s: what is put in order in a workspace taken while open arrives without its order.
3. The steps of both are kept as sequences, for pages and media, each taken by a second site. They can't be tried in the Library: its folders are changed in Main only, and it has no order, as it is listed by name.

**Failing first:** `tests/staged-back-in-its-place.test.ts`. One change deletes B among A, B, C and D, and the next restores it, which puts it last. Staged in one workspace of a second site, they gave A, B, C, D there and not A, C, D, B, for pages and media. With the others put in order by a change between the two, it was right already: staging an order names each item there, also one that waits to be deleted.

**The fix** (`stagePage` in `change-transfer.ts`): the deletion is taken back with `takeOut`, as an undo in a workspace does, and the item is then put where the later change has it among the rest, as one that comes out of Main's bin is.

**Mended again, 2026-12-31, after `1151`.** Two of the tests above gave A, C, D, B and not D, B, C, A once `1151` had a restore put an item where it was. The change was right; staging it was not. Where the item goes was worked out from Main's order, so an order staged in that workspace before it was written over. It had passed because a restore used to put the item last, where nothing needed to be written.

- **Failing first,** for pages and media, each after an order staged in the same workspace: an item restored that is in the recycle bin there; an item made, which gave A, B, X, C, D and not D, C, A, B, X; and a second order, which was refused as put in another order there since.
- **The fix** (`inTheirOrder` in `change-transfer.ts`): all three read a parent's children as the workspace will leave them. A workspace that holds a staged change takes no order by hand (it answers 409, "A staged change is not edited here"), so no such order is there for it to meet: tried 2026-12-31 for pages and media on SQLite.

**Left to `1079`:** a deletion that the first site *undid*, where the undo puts the item between others. The bundle of an undo doesn't say where the item stood, so it goes last on the other site however it is staged.

No operation and no command added: `bin`, `restore`, `sort` and `undo` are in the pairs and sequences.
