# 1091 — Every route says what it asks of the person

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1119, 1120, 1123

## Story

As a site's owner, I want each route to name the question it asks before it answers with an item, so that a new route can't answer more than opening the item would.

## Context

Part 4 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Twelve stories of 0.117.0 (`988` to `995`, `1003`, `1010`, `1019`, `1067`) are each a route that asked something other than whether the person may open the item: a lookup by id, a copy, a version, a search total, a log entry, a dry run. Each route does its own asking, so nothing shows which ones ask too little.

`1034` tries every route as every kind of person, from outside, against a table of what each may do. This story is the inside of that: the route says what it asks where it is registered, and `1034`'s table is read from it. `1034` has no release set.

Beside [`permissions-tidy-up.md`](../../proposals/permissions-tidy-up.md), which this neither needs nor settles.

Not to be started before 0.117.0 is out.

## Plan

**What is so today.** About 530 routes are registered in some 55 tables (`packages/server/src/route-table.ts`), the back office's own and the remote protocol's. The Management API's operations come from its contract and are authorized by id (`api-management/src/authorization.ts`). A write already says what a locked site does with it, and `tests/locked-writes.test.ts` fails for one that doesn't. This is the same idea, so the same shape.

“May open this item” is answered by several functions: `mayOpenPage` and `mayOpenParent` (`access-pages.ts`), `canReadDocumentAt`, `mayDocumentAt` and `mayChangeAt` (`authorization.ts`), `mayOpenAt` (`workspaces.ts`), `maySeeMedia` (`media-library.ts`), `mayOpen` and `reachOf` (`content-commands/reach.ts`), `openableNodes` and `readableNodes` (`openable.ts`), and `mayBrowseLive`.

**In order**

1. **One function,** `mayOpenItem(principal, { kind, chain, trashed })` in `authorization.ts`, pure: the kind's areas, the start folder, the bin and *Read*. `openableNodes` is the one that finds the places for a list. The others call these or go. **Languages:** a group's languages limit what it may change and not what it may read (`docs/permissions.md`), so the function takes them for a change and refuses no reading by them.
2. **`asks` on a route,** a value of `opens(kind)`, `opensKind(kind)`, `area(name)`, `administrator` or `nothing(why)`. `read`, `write` and `any` take it, and `listRoutes` gives it. A route that lists several kinds names each.
3. **The Management API's** operations are named in one table by id, `packages/server/src/asked-of-operations.ts`, as `locked-writes.ts` does for writes.
4. **The tables are filled one file at a time,** each route read as it is named. The type makes `asks` required only once the last is done, so that each commit builds.
5. **A test** fails for a route or an operation with none, and for `nothing` with no reason. Naming doesn't prove asking: `ids-ask-what-opening-asks.test.ts` does for reading by id, and `1034` for the rest.

An extension's own routes are its own, and not in this.

**A route found asking too little** is mended as the fourth criterion says, on a private branch, and not named here before.

**Size:** L, not M: 530 routes and the contract's operations are each read once.

After `1119`, `1120` and `1123`, which take routes away. Before `1034`.

## Acceptance criteria

- [ ] Each route of the Management API, of the back office's own routes and of the remote protocol that answers with an item's content, its name or a count of items names what it asks, where it is registered: that the person may open the item, may open its kind, has an area, or nothing, with why.
- [ ] A test fails for a route that names nothing, and for one that asks nothing and gives no reason.
- [ ] Each question is one function, which the routes call: whether a person may open an item takes in their areas, their start folders, their *Read* permission and the recycle bin, and whether they may change it takes in their languages as well. The routes mended in the stories named above call it and keep no check of their own.
- [ ] No answer changes, but where a route asked less than opening the item does. Each of those is listed here, mended, and in the release notes under `### Security`, and stays out of the public repository until it is.
- [ ] `tests/ids-ask-what-opening-asks.test.ts` passes unchanged, and `1034` says that its table is read from what the routes name.
- [ ] `docs/permissions.md` says where a route names what it asks.
- [ ] No new `crombolo` command: the commands with `--profile` go through these routes. No operation added, so nothing joins the pairs and sequences of `938`.
