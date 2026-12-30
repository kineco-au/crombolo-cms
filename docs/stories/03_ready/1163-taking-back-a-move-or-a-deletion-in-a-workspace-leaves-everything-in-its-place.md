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

- [ ] A move and a deletion taken back leave the item where Main has it among the others, for pages, media and Library items.
- [ ] Nothing made in a workspace is left inside the bin by staging a change again, or in a linked workspace.
- [ ] The seed's steps pass and are kept, or are another story's.
- [ ] No new `crombolo` command and no operation added: `crombolo workspace` takes back a change already.
- [ ] Release notes.
