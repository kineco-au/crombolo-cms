# 1313 — An undo in a workspace puts an item back in its order though the one before it was binned there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As an editor who undoes one change in a workspace, I want the item back where Main has it among the others, so that what I binned beside it doesn't move it.

## Context

Above holds Before, Item and After. In a workspace Before is put in another place, then binned, and the change to Item is undone. Item then comes after After, where Main has it before. Found 2026-12-31 by a random sequence (`938`, seed 114420193). 0.117.1 shows the same order once the workspace is published.

It is in `putBackInOrder` (`packages/data/src/child-order.ts`), which `1159` wrote for an item put back among what the workspace has in an order of its own.

## Acceptance criteria

- [ ] An item whose change is undone in a workspace stands where Main has it among those still there, with one binned or deleted there before it, after it, or both.
- [ ] It is so in the workspace and once it is published.
- [ ] What `1159` decided holds: the rest keep their order.
- [ ] The kept sequence *put in order and binned, and another undone* passes, and its entry is off the waiting list (`tests/support/operation-pairs-waiting.ts`).
- [ ] The same tests pass on Postgres. No new command.
