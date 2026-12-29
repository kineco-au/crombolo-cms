# 964 — A job runs once, where it can

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want a job to run on a server that has it, once, and to stop being tried when it can’t work, so that a deploy or a bad job doesn’t repeat work or bring the site down.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

- **A server still on the old code** claims a job or an event only the new code handles, and fails it for good with no other try (`packages/server/src/owner-jobs.ts`, `webhooks.ts`).
- **A server that let a job go** can put it back while another runs it, or mark one that is done as waiting: `release`, `fail` and `heartbeat` in `packages/data/src/repositories/jobs.ts` don’t ask who holds it.
- **A job that brings its server down** is queued again for ever, as the count is looked at only when it throws. `docs/rendering.md` says five tries in all.
- **An occurrence of a schedule** is lost by a stop between two writes (`runSchedules`), and a delivery held by a server that died waits up to an hour, not fifteen minutes.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A job or event a server has no code for waits for one that has, and fails, saying so, only once no server has had it for a day.
- [x] Only the server that holds a job changes it, and one that is done stays done.
- [x] A job is tried five times in all, however each ended. So is a delivery, by its own limit.
- [x] An occurrence of a schedule is queued or still due after a stop, never neither.
- [x] What a dead server held is let go within the time the docs say.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/jobs-run-once.test.ts`): each fault, as read, for jobs, events, schedules and deliveries. An event job whose handler the server hadn't was also marked done, unrun. A schedule's occurrence was gone where the server stopped between its two writes.

**Only where its code is.** A claim names the jobs the server has (`JobsHere` in `repositories/jobs.ts`), an event's job by its `alias`. Once a minute a server that isn't behind the database looks at those due that it hasn't (`failCodeless`): when one was first seen so is kept in `claimed_at`, unused while a job
waits, so no migration. A server that has the code clears it, on or off. Deliveries say *Waiting for a server with the code that handles it.* and date it by `update_date`.

**Who holds a job** is `claimed_by`, now the node's name and an id made at each claim, as a node started again under its own name is another. `heartbeat`, `succeed`, `fail` and `release` change only what that claim holds. A run that has lost its claim has its `signal` aborted. A delivery is held by its count of tries.

**Tries.** `releaseStale` fails what has used them all, for jobs and deliveries. A clean stop still isn't counted, as `docs/rendering.md` and `187` have it.

**Not covered.** An old server that dispatches an event doesn't know a newer one handles it, so makes no delivery for it (`docs/webhooks.md`).
