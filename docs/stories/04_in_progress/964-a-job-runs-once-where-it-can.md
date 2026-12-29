# 964 — A job runs once, where it can

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want a job to run on a server that has it, once, and to stop being tried when it can’t work, so that a deploy or a bad job doesn’t repeat work or bring the site down.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **A server still on the old code** claims a job or an event only the new code handles, and fails it for good with no other try (`packages/server/src/owner-jobs.ts`, `webhooks.ts`).
- **A server that let a job go** can put it back while another runs it, or mark one that is done as waiting: `release`, `fail` and `heartbeat` in `packages/data/src/repositories/jobs.ts` don’t ask who holds it.
- **A job that brings its server down** is queued again for ever, as the count is looked at only when it throws. `docs/rendering.md` says five tries in all.
- **An occurrence of a schedule** is lost by a stop between two writes (`runSchedules`), and a delivery held by a server that died waits up to an hour, not fifteen minutes.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A job or event a server has no code for waits for one that has, and fails, saying so, only once no server has had it for a day.
- [ ] Only the server that holds a job changes it, and one that is done stays done.
- [ ] A job is tried five times in all, however each ended. So is a delivery, by its own limit.
- [ ] An occurrence of a schedule is queued or still due after a stop, never neither.
- [ ] What a dead server held is let go within the time the docs say.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
