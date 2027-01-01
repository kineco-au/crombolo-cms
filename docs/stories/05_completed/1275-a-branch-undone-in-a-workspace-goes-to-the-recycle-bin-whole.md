# 1275 — A branch undone in a workspace goes to the recycle bin whole

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want pages that an undo deletes to stay in what they were in when they go to the recycle bin, so that restoring the top one brings the rest back with it.

## Context

Found 2027-01-01 while `1119` was built. An undo made in a workspace moved each item that the change had made to the recycle bin by itself. A page and those below it, made together, were in the bin side by side, and restoring the top page brought back that page alone. An undo made in Main at once kept the branch together.

It has been so since 0.113.0, the first release with an undo in a workspace (`833`). From 0.118.0 each undo is a change to publish (`1119`), so it would have been so for all of them.

## Plan

1. Failing tests: a branch three deep, of pages and of media, made in a change that is undone.
2. What goes with something above it is not moved by itself. What was in the recycle bin by itself before the change goes back there by itself, first.

**Commands.** None is added: `crombolo revert` goes through the same route. **Operations.** None is added. The pairs and sequences of `938` hold an undo to the same rule, and showed the fault.

## Acceptance criteria

- [x] Pages three deep that a change made are in the recycle bin as they stood once it is undone, and are restored together.
- [x] The same of media.
- [x] What a change made below a page of the site goes to the bin by itself, with all below it.
- [x] Library items made in a folder go to the bin, and each can be restored to that folder.
- [x] The tests of pages and media fail before the change.

## Implementation

**The failing tests first,** in `tests/undo-bins-a-branch-whole.test.ts`: the two of a branch three deep and the one below a page of the site failed, as each item was at the top of the bin. The Library's passed: an item holds no other, and the folder it is in stays.

`takenAway` in `packages/server/src/change-undo.ts` decides what is moved, and in which order, from the pages and where each was. It is a pure function with a table of cases.
