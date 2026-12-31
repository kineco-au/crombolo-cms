# 1301 — An order made in a workspace counts what the workspace restores

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1298

## Story

As someone who puts pages in order in a workspace, I want what the workspace restores or moves there to be part of that order, so that the order I publish is the one I made.

## Context

Left by `1298`, and tried there on SQLite for pages, media and Library items. A workspace holds B’s restore, taken from another site. Its list of what is there has A, C and D without B, and an order that names B is refused. D, C, A put in order there gives C the number B has, so the publish leaves two at one number.

`sort` (`packages/data/src/repositories/documents.ts`) takes only what is below the parent in Main, or was made there in the workspace. `allPlaces` (`packages/data/src/child-order.ts`) leaves out what the workspace moves there.

A workspace’s tree shows Main’s places and order: moves, orders and what is moved to the recycle bin show only once published ([workspaces.md](../../workspaces.md)). That is wider than this story.

## Plan

1. **Failing first:** an order by hand beside a staged restore, that names the restored item and that doesn’t, for the three kinds; the same beside an item a taken change moves in from another parent.
2. An order made in a workspace is of all that will be below the parent. One it doesn’t name keeps its place after the one before it. What the numbers are is a pure function, tried by cases.
3. The workspace’s list shows what it brings out of Main’s recycle bin where it will be.
4. **Two at one number at a publish** can still come about otherwise: a linked workspace’s twin takes its old number, and a workspace may hold places from before this. The publish gives each a number of its own, in the order they are shown, rather than refusing.

## Acceptance criteria

- [ ] An order made in a workspace that names what it restores or moves there is taken, and is the order a publish leaves, on both databases, for pages, media and Library items.
- [ ] One that doesn’t name it keeps it after the item it follows, and leaves no two at one number.
- [ ] The workspace’s list shows what it restores where it will be, once, and not in the recycle bin.
- [ ] An item moved in from another parent by a taken change stands where it does on the site the change is from, also beside an order.
- [ ] A publish leaves no two at one number, however the workspace came to give them.
- [ ] The changed operation is in the pairs and sequences of `938`.
