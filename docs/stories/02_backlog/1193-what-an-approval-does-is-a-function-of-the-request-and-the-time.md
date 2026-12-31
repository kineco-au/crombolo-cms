# 1193 — What an approval does is a function of the request and the time

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want publish now, schedule or wait to be decided by one function, so that the answer is a table, before `1173` makes publishing one act.

## Context

The first step of item 7 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `approvedWhole` in `packages/server/src/workspace-requests.ts` decides at 2145-2155 whether the last approval publishes, schedules or waits, from the request, the release, the time to unpublish and now. `askOfScheduled` (2310-2321) decides whether this is the last approval; `mergeWithoutApproval` (2580-2600) who is passed over; `skippedOf`, `rejectedNow` and `marksAt` are pure now.

The views and the marks are left: the marks have a fault of their own (a loss's mark is written twice, and one of the two cuts the title to the column's length), and the publish goes with `1173`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `whatApprovalDoes(request, release, until, now)`, `isLastApproval(…)` and `passedOver(…)` in `workspace-request-decisions.ts`, beside `workspace-standing.ts`.
2. `approvedWhole` calls the first under its lock, and still calls itself again where a release took the workspace meanwhile.
3. A table: a time ahead, a time past, in a release, on hold, with a time to unpublish, the last of two stages.

**What may break.** The row is locked before anything is decided, and what is decided is acted on under the same lock: the function is called inside it, with what was read inside it.

## Acceptance criteria

- [ ] The three functions are tried by a table with no site.
- [ ] `underLock` and `underApproved` take the request's row first, as before: `tests/held-locks.test.ts` passes unchanged.
- [ ] `tests/workspace-requests.test.ts` and `workspace-request-marks.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
