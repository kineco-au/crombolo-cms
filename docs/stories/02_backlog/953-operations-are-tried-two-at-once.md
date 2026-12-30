# 953 — Operations are tried two at once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 938, 940, 1124

## Story

As one of several people working on a site, I want what I do to work while somebody else does something to the same item, so that neither of us loses work or is shown a server error.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. `938` tries one step after another. Story `081`’s load test has several writers save, publish, move,
sort and delete pages in Main at once, and then checks the tree. It doesn’t reach workspaces, their publishes, undo, imports, media or the Library, and `907`
was a fault of two servers publishing.

## Plan

**Today.** The pairs (`tests/support/operation-pairs.ts`) wait for each step's answer, and one administrator does both. Each operation says what it should leave (`meant` in `operations.ts`), so what either order would leave can be worked out without doing it.
`secondServer` (`tests/support/second-server.ts`) puts another server on a site's database.

1. **Two people at once,** `tests/support/operation-pairs-at-once.ts`: a second administrator, and both steps sent without waiting. After `1119` two steps meet in three places: in one workspace, in two workspaces published at once, and where
   a publish meets what else changes Main, such as an undo, or what is deleted from the bin.
2. **The rules:** each step is done whole or refused with a reason a person can act on. A refusal for the other's change (409) or a busy site (503, `081`) is right. What is left is what one order of the two leaves, one refused taken as not done. Then `expectUndamaged`.
3. **What makes no sense at once** is on a list with why, such as a step on what the other makes.
4. **The slow ones against the rest:** a workspace's publish, an import, an undo and emptying the bin, each while pages are saved and other workspaces published. `meanwhile(point, …)` (`960`) puts the second step inside the first, where one is named, so that they meet every time and not by luck.
5. **Where:** on SQLite one server and one pair in eight on every push, chosen by its name; all of them, and two servers on Postgres, on release builds. A failure prints the pair, which `-t` runs again, ten times over with `CROMBOLO_AT_ONCE=10`, as a race may not show at once.

**Tests, failing first:** `tests/operations-at-once.test.ts`, committed failing, then by cause. `907`'s fault, two servers publishing, is shown to be found with its fix taken out.

**What may break:** nothing a site does. A test that fails one time in twenty is a fault to find, not to try again.

**Order:** after `1124`; after `1097` and `1098` too if they are ready, as they change when a publish writes its files. **Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only. Size M.

## Acceptance criteria

- [ ] Every pair that makes sense at once is tried on the same item, its parent or its child, or is on a list with why not.
- [ ] No answer is a server error, nothing is half done, and what is left is what one order of the two would leave.
- [ ] Two servers are tried on Postgres on release builds; one server on SQLite on every push for a share of the pairs.
- [ ] A failure prints its pair and can be run again by name.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.118.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so, with the time it adds measured and written here.
