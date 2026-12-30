# 1034 — Every route is tried as every kind of person

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1091

## Story

As a site’s owner, I want nobody to read or change what their rights don’t cover, by any route, so that a new route can’t leave a way round.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. In 0.118.0, by the maintainer's decision of 2026-12-30.

Every fault of access in 0.117.0 was found by reading: `989` to `995`, `1003`, `1010`. `tests/ids-ask-what-opening-asks.test.ts` covers reading an item by its id; nothing covers the rest.

## Plan

**After `1091`.** That story has each route say what it asks, which nothing checks but for reading by id. This one checks it, so the two are worth little apart.

**Decided by the maintainer, 2026-12-30:** it is in 0.118.0, straight after `1091`.

**What is so today.** `tests/ids-ask-what-opening-asks.test.ts` walks every route that takes an id, as five kinds of person, with lists of those left out and why. `tests/support/item-routes.ts` knows how to call each. Changes, lists, counts and commands aren't walked.

**In order**

1. **The people** in `tests/support/kinds-of-person.ts`: those of the first criterion, each made once on one site that has something of every kind inside and outside their reach.
2. **The table** in `tests/support/what-each-may-do.ts`: for each thing a route may ask (`asks`, from `1091`), and whether it reads or changes, what each person is answered. It is written from `docs/permissions.md` and not from what the site answers.
3. **The walk,** from `listRoutes` and the contract's operations. Each route is called with an item in reach and one out of it. A refusal must be the same as for something that isn't there. An answer is searched for the names, ids and counts of what is out of reach: each such item has a name found nowhere else.
4. **How to call a route** that needs a body is in `item-routes.ts`. One with no example fails the test, so nothing is left out unsaid.
5. **The commands** with `--profile`, from the command line's own list, as the same people. Those that go through a route already walked are named by that route and called once.

A change that is allowed is called last, or rolled back, so that one route doesn't spoil the next.

**How long it takes.** Eleven kinds of person and a few hundred routes are some thousands of requests, in one process on one site. It is split into files by area and runs in CI on SQLite; on Postgres for a release, as the pairs are.

**What may break:** nothing in `packages/`. The branch stays private, and isn’t merged until each fault it finds is mended.

The test then takes over the reason lists of `ids-ask-what-opening-asks.test.ts`, which goes once each of its cases is in the walk.

## Acceptance criteria

- [ ] A test goes through every route of the Management API, the back office’s own routes and the remote protocol as each kind of person: not signed in, a member, a user with no area, with each area alone, limited to a branch, to some languages and to some fields, a service account of each scope, and an administrator.
- [ ] What each may do is said once, in a table the test reads, by what the route reads or changes and not route by route. A new route with no place in it fails the test.
- [ ] A route answers no more of an item than opening it would, counts and totals included.
- [ ] The same for the commands of `crombolo` with `--profile`.
- [ ] Each fault found is a story of its own, and stays out of the public repository until it is fixed.
- [ ] No new `crombolo` command: it adds tests only.
