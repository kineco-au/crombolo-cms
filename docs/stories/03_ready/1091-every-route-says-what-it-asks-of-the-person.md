# 1091 — Every route says what it asks of the person

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As a site's owner, I want each route to name the question it asks before it answers with an item, so that a new route can't answer more than opening the item would.

## Context

Part 4 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Twelve stories of 0.117.0 (`988` to `995`, `1003`, `1010`, `1019`, `1067`) are each a route that asked something other than whether the person may open the item: a lookup by id, a copy, a version, a search total, a log entry, a dry run. Each route does its own asking, so nothing shows which ones ask too little.

`1034` tries every route as every kind of person, from outside, against a table of what each may do. This story is the inside of that: the route says what it asks where it is registered, and `1034`'s table is read from it. `1034` has no release set.

Beside [`permissions-tidy-up.md`](../../proposals/permissions-tidy-up.md), which this neither needs nor settles.

Not to be started before 0.117.0 is out.

## Acceptance criteria

- [ ] Each route of the Management API, of the back office's own routes and of the remote protocol that answers with an item's content, its name or a count of items names what it asks, where it is registered: that the person may open the item, may open its kind, has an area, or nothing, with why.
- [ ] A test fails for a route that names nothing, and for one that asks nothing and gives no reason.
- [ ] Each question is one function, which the routes call: whether a person may open an item takes in their areas, their start folders, their languages and the recycle bin. The routes mended in the stories named above call it and keep no check of their own.
- [ ] No answer changes, but where a route asked less than opening the item does. Each of those is listed here, mended, and in the release notes under `### Security`, and stays out of the public repository until it is.
- [ ] `tests/ids-ask-what-opening-asks.test.ts` passes unchanged, and `1034` says that its table is read from what the routes name.
- [ ] `docs/permissions.md` says where a route names what it asks.
- [ ] No new `crombolo` command: the commands with `--profile` go through these routes. No operation added, so nothing joins the pairs and sequences of `938`.
