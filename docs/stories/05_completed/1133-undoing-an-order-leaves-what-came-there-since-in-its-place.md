# 1133 — Undoing an order leaves what came there since in its place

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 947, 1059, 1070, 1071

## Story

As an editor, I want undoing a change of order to put back that order and nothing else, so that a page I have put first since, the home page say, stays first.

## Context

A review of 0.117.0 on 2026-12-30 read two faults from the code, the second following from the first:

1. Pages A, B, C are sorted C, A, B, in a publish that also edits A.
2. D is made and put first: D, C, A, B.
3. The publish is undone. The pages stood A, D, B, C, with A and D at one place, where D, A, B, C is right.
4. That undo is undone. It was refused, 409, "changed again since", though nobody had changed anything.

Followed through a workspace's publish, a third: an order given in a workspace, by hand or by an undo there, gave an item the same place as one that came there in Main since the workspace began.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. — `tests/undo-a-sort-after-another-came.test.ts`: 30 of its 34 tests failed, with the wrong order or two items at one place; the four that passed are undone by `crombolo site revert`, which was right.
- [x] The items a change put in order take back their order in the places they hold, and what is among them since stays there. — Pages and media, below a parent and at the top level, in Main and in a workspace.
- [x] Each undo can be undone, and undone again.
- [x] It holds where the change also moved, deleted or made an item there, and after another undo has put one back among them.
- [x] After a publish no two items have one place.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`: putting in order, undoing and publishing are in them already.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **The undo:** `sortBack` (`packages/server/src/change-undo.ts`) numbered the items from 0. It now uses `inTheirPlaces`, as `ordersPutBack` in `@crombolo/transfer` has since `947`, so both give one result and undoing the undo finds what the first one recorded.
- **In a workspace** the places are those the workspace gives (`placedChildren` in `documents.ts`), so an item the undo puts back there is counted.
- **The publish** (`apply` in `packages/content/src/workspace-merge-run.ts`): once all is moved, put in order and removed, what Main put at a place the workspace gives comes after it (`givingWay`, now in `child-order.ts` of `@crombolo/data`), as an undo has done since `1059`.

Two records of the order are still kept by an undo of a publish that also changed an item. They now say the same.

Two items left at one place by an earlier release stay so until they are put in order.
