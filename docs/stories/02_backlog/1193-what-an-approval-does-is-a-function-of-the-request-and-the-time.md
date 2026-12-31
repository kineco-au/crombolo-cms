# 1193 — What an approval does is a function of the request and the time

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want publish now, schedule or wait to be decided by one function, so that the answer is a table, before `1173` makes publishing one act.

## Context

The first step of item 7 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), in `packages/server/src/workspace-requests.ts`.

- **`approvedWhole`** (2119) reads the request again, the release, the time to unpublish and the clock, and decides whether the last approval publishes, schedules or waits. It writes the approval and the time, or publishes through `mergeApproved`.
- **`askOfScheduled`** (2285) decides whether this approval is the last one: every other part is approved or skipped, and one stage needing one more approval is left in each part being decided. Then it reads what is scheduled.
- **`mergeWithoutApproval`** (2544, 154 own lines) decides which workflows are passed over, which are not approved, and whether every part is done and only the publish is missing.
- **`skippedOf`** (2355), **`rejectedNow`** (1572) and **`marksAt`** (1568) are pure now, but are closures.

**One thing this doc had wrong.** `approvedWhole` decides *before* it takes the lock, not under it. Where there is a time, it looks again under the lock for a release that took the workspace meanwhile, and if so starts over. That order is kept: whether it is right is for `1173`.

The views and the marks are left: the marks have a fault of their own (a loss's mark is written twice, and one of the two cuts the title to the column's length), and the publish goes with `1173`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** `1119` and `1123`, in 0.118.0, touch this file. Step 1 reads it again; the rest is firm. `1173` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read the functions again** once `1119` and `1123` are in.
2. **`workspace-request-decisions.ts`**, beside `workspace-standing.ts`, with `marksAt`, `rejectedNow` and `skippedOf` moved. `skippedOf` answers a refusal in place of throwing it, and its caller throws.
3. **`whatApprovalDoes({heldBy, publishAt, inRelease, until, now})`** gives one of:
   - `{does: 'publish'}`
   - `{does: 'schedule', at}`
   - `{does: 'wait', passed, untilPassed, dropsTime}`: the time that has passed, if any; whether its time to unpublish has; and whether the release's time replaces its own.

   `now` is an argument and read once; today the clock is read twice.
4. **`isLastApproval(parts, deciding)`** out of `askOfScheduled`.
5. **`passedOver(parts, covering)`** out of `mergeWithoutApproval` gives `{passedOver, unapproved, approved, stuck}`. Which parts are then claimed is still read under the lock.

**Tables of cases.** `whatApprovalDoes`: no time; a time ahead; a time past; held, with each of the three; in a release, with and without a time; the time to unpublish past, alone (it waits), with a time ahead (it is scheduled) and in a release (it waits for the release). `isLastApproval`: one part; two with one approved, skipped and waiting; the last of two stages; a stage that needs two. `passedOver`: not sent; sent with some approved; every part done; a workflow that covers it now and didn't when it was sent.

**Risk.** What is scheduled is written under the request's row and then the time's row, in that order. No lock moves.

**Pinned today by** `workspace-requests.test.ts`, `workspace-request-marks.test.ts`, `without-approval.test.ts`, `approvals-per-workspace.test.ts` and `held-locks.test.ts`.

## Acceptance criteria

- [ ] The three functions, and the three moved, are tried by a table with no site.
- [ ] `underLock` and `underApproved` take the request's row first, as before: `tests/held-locks.test.ts` passes unchanged.
- [ ] A workspace with a time, put in a release while its last approval is given, still waits with the release, held by a test.
- [ ] `tests/workspace-requests.test.ts` and `workspace-request-marks.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
