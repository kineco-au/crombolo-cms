# 1301 — An order made in a workspace counts what the workspace restores

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1298

## Story

As someone who puts pages in order in a workspace, I want what the workspace restores or moves there to be part of that order, so that the order I publish is the one I made.

## Context

Left by `1298`, and tried there on SQLite for pages, media and Library items. A workspace holds B’s restore, taken from another site. Its list of what is there has A, C and D without B, and an order that names B is refused. D, C, A put in order there gives C the number B has, so the publish leaves two at one number.

`sort` (`packages/data/src/repositories/documents.ts`) takes only what is below the parent in Main, or was made there in the workspace. `allPlaces` (`packages/data/src/child-order.ts`) leaves out what the workspace moves there.

A workspace’s tree shows Main’s places and order: moves, orders and what is moved to the recycle bin show only once published ([workspaces.md](../../workspaces.md)). That stays so, and is `1304`: showing only what is restored would make one kind of thing the exception to the rule, in the tree and in the recycle bin’s list.

## Plan

1. **Failing first:** an order by hand beside a staged restore, that names the restored item and that doesn’t, for the three kinds; the same beside an item a taken change moves in from another parent.
2. An order made in a workspace is of all that will be below the parent. One it doesn’t name keeps its place after the one before it. What the numbers are is a pure function, tried by cases.
3. **Two at one number at a publish** can still come about otherwise: a linked workspace’s twin takes its old number, and a workspace may hold places from before this. The publish gives each a number of its own, in the order they are shown, rather than refusing.

## Acceptance criteria

- [x] An order made in a workspace that names what it restores or moves there is taken, and is the order a publish leaves, on both databases, for pages, media and Library items.
- [x] One that doesn’t name it keeps it after the item it follows, and leaves no two at one number.
- [x] An item moved in from another parent by a taken change stands where it does on the site the change is from, also beside an order.
- [x] A publish leaves no two at one number, however the workspace came to give them.
- [x] The changed operation is in the pairs and sequences of `938`.

## Implementation

**The tree stays as it is.** `docs/workspaces.md` still says that a workspace’s tree does not show moves, orders and moves to the recycle bin. Showing what is restored alone would make it the one exception. All of it is `1304`.

**An order made by hand.** `sort` (`packages/data/src/repositories/documents.ts`) takes what the workspace moves below the parent, as it takes what is there.

- **What is read:** whether the workspace moves anything there (`movedInto`), and only then all that will be there (`leftBelow`).
- **What is decided:** `orderWithMovedIn` (`packages/data/src/order-with-moved-in.ts`), pure, by cases in `tests/order-with-moved-in.test.ts`. One that isn’t named goes after the one it follows. One that goes last with no number stays so.
- **What is written:** the number of what is moved goes with its move, the rest with the order.

Staging a change and undoing one choose exact numbers themselves, with what is moved there in mind, so they say `exact` and are left as they were. A dry run asks the same question (`maySort`). `crombolo content sort` finds what is moved there by name or key.

**Sorted by name or date** (`sortChildrenBy`), what is moved there is not among those sorted: it stays after the one it follows.

**Two at one number at a publish.** A refusal would name what nobody can easily put right, so the publish gives each its own, in the order they are shown: `givingWay` (`packages/data/src/child-order.ts`), which it ran already. Its answer says nothing more than before. Two still reach it from a workspace with places from before this; that is tried. An item made there that Main then has too was expected to, and doesn’t: in one place its order is kept, and in two the publish waits until somebody moves it, which gives it a new number.

**A staged change** takes no order by hand until its workspace is opened to work in, as before.

**An item moved in from another parent by a taken change** stood right already, alone and before or after an order: `1298` had mended it. Now an order by hand may name it.

**The pairs and sequences of `938`.** No pair of `move` then `sort` on one item was tried in a workspace, and the sequences skipped an order beside anything moved, as it was refused. Both exceptions are gone.

**Tests.** `tests/order-counts-what-is-restored.test.ts`, for pages, media and Library items, and `tests/order-with-moved-in.test.ts`. On SQLite these and 21 files beside them pass (845), and all the `operation-*` files but those of types (3,218). On Postgres the story’s own, `staged-back-in-its-place`, `stored-damage`, the carried pairs, the sequences and `operation-one-step` pass (607). The random sequences were not run.
