# 1163 — Taking back a move or a deletion in a workspace leaves everything in its place

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1159

## Story

As an editor, I want a move or a deletion I take back in a workspace to leave everything where it was, so that the publish does what I see.

## Context

Found 2026-12-31 while building `1159`, which mended the same for an item that was put in order.

1. **The item lands in the wrong place.** Among A, B, C and D, a workspace moves or deletes A, puts the others in the order C, B, D, undoes A, and is published. The order is C, A, B, D; A should be first. Confirmed on SQLite.
2. **A page made there may be left inside the bin.** Two more places take back a move or a deletion without `keepFromBin`: `packages/server/src/staging-again.ts` (a change staged again) and `packages/server/src/linked-workspaces.ts`. In a copy and a release, the same left a page inside what Main had put in the bin since. Read, not tried.
3. **Seed 652161740,** media, workspaces taken while open: in one workspace delete *Item*, delete *Deep* within it, undo *Item*. On the other site *Deep* is out of the bin. Not traced.

## Plan

1. `putBackInOrder` (`packages/data/src/child-order.ts`) is called where a move or a deletion is taken back too, where the workspace has put the others there in order. `WorkspaceRepository.takeOut` is the place.
2. Try each of the two in point 2, failing first, and call what the copy calls. Where one can't happen, say why here.
3. Trace the seed's steps on both sites. Mend them here if the cause is here; otherwise give them to `1078` and say so.

`1146` and `1088` change `child-order.ts` too.

## Acceptance criteria

- [x] A move and a deletion taken back leave the item where Main has it among the others, for pages, media and Library items.
- [x] Nothing made in a workspace is left inside the bin by staging a change again, or in a linked workspace.
- [x] The seed's steps pass and are kept, or are another story's.
- [x] No new `crombolo` command and no operation added: `crombolo workspace` takes back a change already.
- [x] Release notes.

## Implementation

**Failing first, 2026-12-31.** A page, a media item and a Library item each gave C, A, B, D by an undo, a waiting change dropped and a move back (`tests/workspace-take-back-in-its-place.test.ts`). A source staged again and a linked workspace gave the same for a page. In a linked workspace, a page made in one whose deletion was undone at the other end stayed inside Main's bin.

1. **The place.** `WorkspaceRepository.takeOut` calls `putBackInOrder` where a move or a deletion was dropped too, not only an order, and takes the kinds to drop. `staging-again.ts` and `linked-workspaces.ts` call it in place of `dropPending`. A move back to where Main has the item (story `627`) takes the move back as well, and does the same.
2. **Inside the bin.**
   - *A linked workspace:* the deletion undone at the other end, as above. It calls `keepFromBin` once all is written, as a copy does. A move can't leave anything there: an item Main has in the bin is read as gone, so its move being undone is a conflict, not taken.
   - *A source staged again:* it can't happen, so nothing was added. What was made in an item is an edit that needs all it is in, so the source's move of that stays, and a deletion of it is refused as a conflict. Nothing can be made in what is deleted there. A test holds the first.
3. **The seed** was a fault of the tries, not of the site. *Deep* went to the bin with *Item*; deleting it again there does nothing, as in Main, so undoing *Item* brings it back. The tries counted it as deleted by itself. Taking the workspace while open had no part in it. Its steps are kept, as are a move and a deletion undone with the others put in order.

The order of the items is held on SQLite and Postgres. No new operation: `undo`, `move`, `bin` and `sort` are in the pairs and sequences, whose rule for an undone item now has it among the others.
