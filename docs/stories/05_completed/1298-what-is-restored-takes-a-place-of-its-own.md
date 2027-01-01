# 1298 — What is restored takes a place of its own where the same workspace also brings an order

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S to M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who takes changes from another site, I want an item that comes back from the recycle bin to stand where it stands there, so that my pages aren’t in another order than the one that was approved.

## Context

Found on 2027-01-01, as `tests/staged-back-in-its-place.test.ts` failed once `1146`’s check looked at what every test leaves behind.

Two sites have A, B, C and D. B is deleted on both. On the first the rest are put in the order D, C, A, and B is restored: D, B, C, A. Both changes are staged in one workspace of the second and published. There B and C then have the same number in the order. Which comes first rests on which is older: with C made before B it is D, C, B, A.

`placeAmong` (`packages/server/src/change-transfer.ts`, from `1151`) gives what is restored the number of the item after it, for that one to give way at the publish. `givingWay` (`packages/data/src/child-order.ts`) moves only what the workspace gave no number, and an order staged before (`1164`) gave C its own.

By reading, 0.117.1 doesn’t have it: there `placeAmong` numbers the whole order again. Not tried there.

## Plan

1. **Failing first,** in `tests/staged-back-in-its-place.test.ts`, for pages, media and Library items, with the second site’s items made in two orders: an item restored after an order, an order after an item restored, two restored, and one made after one restored.
2. What each item’s number has to be is a function of the order wanted and the numbers there are, in a file of its own, tried by cases.
3. Whether `content check` should name such a place before the publish is settled by whether one can still be staged.

## Acceptance criteria

- [x] What is restored by a change taken from another site stands where it does there, also where other changes taken into the same workspace bring an order, restore another item or make one, on both databases, for pages, media and Library items.
- [x] No two items are left with one number by those changes.
- [x] A check before the publish names two at one place, or the doc says why none can be there.
- [x] No operation is added or changed, or it is in the pairs and sequences of `938`.

## Implementation

**Failing first:** `tests/staged-back-in-its-place.test.ts`, *what is restored beside other work staged in the workspace*, 36 cases on SQLite, and the two of `1164` that `1146`’s check had shown. 32 failed. The fault was wider than the case it was found by:

- an item restored after an order: two at one number, and the wrong order where the other is older;
- an order after an item restored: the same, as the order staged left the restored one out;
- two restored: no two at one number, but the wrong order where the later one is older, and always where they are the last two;
- one made after both: as the first.

**The restored item is numbered with what the workspace has,** and `givingWay` stays as it is. At the publish there is only a list of numbers the workspace gave, and nothing in it says which of two at one number was meant to come first. As the change is staged the order wanted is known. The workspace then shows the order it will publish, too.

- **What is read:** `leftBelow` (`packages/data/src/child-order.ts`), all that will be below a parent once the workspace is published, in that order, with what it brings back or moves there. What was staged before had been read without those.
- **What is decided:** `numbersAround` (`packages/server/src/place-restored.ts`), pure, tried by cases in `tests/place-restored.test.ts`. The restored item goes straight after the one before it. One the workspace gave a number gets another only where it is in the way. One of Main’s gets one only where the publish wouldn’t make it give way.
- **What is written:** `numbered` in `change-transfer.ts`. One the workspace moves there has its number with the move, the rest with the order. An order staged after a restore goes the same way.

**The check before a publish.** Staging a change no longer leaves two at one number. The check still names such a place, as a workspace may hold one staged before this, or one ordered by hand (below): `placesSharedInWorkspaces` passed over what is in the recycle bin, and now reads one that the workspace brings back (`tests/stored-damage.test.ts`).

**Left to 1301: an order made by hand beside a staged restore.** With B’s restore staged from another site, the workspace lists A, C and D without B, and refuses an order that names it. D, C, A put in order there gives C the number B has, so a publish leaves two at one number. Tried on SQLite for all three kinds. The first two criteria were narrowed to changes taken from another site for it. An item moved in from another parent by such a change was not tried, and is 1301’s too. `content check` names two that a workspace orders and brings back at one number.

**Tests:** `staged-back-in-its-place`, `stored-damage`, `shared-places` and `restore-is-a-change` pass on Postgres (117), and those with eleven more files on SQLite (609).

**Found by the pairs after it landed, 2027-01-01.** Where the other site has an item in its recycle bin, and a change that only puts it in order takes it out, that order was refused: *put in another order here since*. The item comes back with no place, and was counted as last, as if somebody had put it there. `stageOrder` leaves such an item out of what it compares, and then puts it where the change has it. The pairs *sort, it there alone binned* had shown it; they had not been run for this story.

**Found by a random run before 0.118.0, 2027-01-01** (seed 374783714). Where one undo brings back a parent and, by itself, a child of it, the child went last on the other site: `leftBelow` left out the children of a parent still in Main’s recycle bin. It lists them now where the workspace takes the parent out. Kept sequences marked `(1298)` have it for pages and media.

**Operations:** none is added, and none does another thing than it did, so the pairs and sequences of `938` are as they were.

**Releases:** by reading, 0.117.1 doesn’t have it. It came with `1151`, which is in no release.
