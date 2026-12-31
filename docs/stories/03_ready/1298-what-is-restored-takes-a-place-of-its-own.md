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

- [ ] What is restored stands where it does on the site the change is from, whatever else the same workspace brings, on both databases, for pages, media and Library items.
- [ ] No two items are left with one number by it.
- [ ] A check before the publish names two at one place, or the doc says why none can be there.
- [ ] No operation is added or changed, or it is in the pairs and sequences of `938`.
