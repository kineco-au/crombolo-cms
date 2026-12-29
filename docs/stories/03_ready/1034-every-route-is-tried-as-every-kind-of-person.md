# 1034 — Every route is tried as every kind of person

**Epic:** I — Hardening · **Priority:** must · **Size:** L
**Depends on:** —

## Story

As a site’s owner, I want nobody to read or change what their rights don’t cover, by any route, so that a new route can’t leave a way round.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

Every fault of access in 0.117.0 was found by reading: `989` to `995`, `1003`, `1010`. `tests/ids-ask-what-opening-asks.test.ts` covers reading an item by its id; nothing covers the rest.

## Acceptance criteria

- [ ] A test goes through every route of the Management API, the back office’s own routes and the remote protocol as each kind of person: not signed in, a member, a user with no area, with each area alone, limited to a branch, to some languages and to some fields, a service account of each scope, and an administrator.
- [ ] What each may do is said once, in a table the test reads, by what the route reads or changes and not route by route. A new route with no place in it fails the test.
- [ ] A route answers no more of an item than opening it would, counts and totals included.
- [ ] The same for the commands of `crombolo` with `--profile`.
- [ ] Each fault found is a story of its own, and stays out of the public repository until it is fixed.
- [ ] No new `crombolo` command: it adds tests only.
