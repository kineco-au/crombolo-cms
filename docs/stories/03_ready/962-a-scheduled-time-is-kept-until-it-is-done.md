# 962 — A scheduled time is kept until it is done

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page to come down when I said, even if the site couldn’t write at that minute, so that nothing stays public past its time.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A due time is deleted before the publish or unpublish is tried, and never put back (`runScheduledPublishing` in `packages/server/src/jobs.ts`, `claimSchedule`). It is lost when editing is paused, when an older server that may no longer write claims it during a deploy,
and when a lock can’t be had in time, which also ends the rest of that run. `docs/operations.md` says that a worker behind the database leaves its jobs for one that is current: nothing does that. Scheduled workspaces keep theirs (`isBusy` in
`workspace-go-live.ts`), though a claim there isn’t renewed, so a publish that takes over five minutes can be claimed twice.

`884` says that a schedule was refused.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A time that can’t be acted on because the site can’t write now is kept and tried again each minute, for pages and Library items, live and coming down.
- [ ] A server stopped partway leaves the time, or the thing done.
- [ ] A server behind the database claims nothing it may not write.
- [ ] One refused for a reason that won’t pass is as it is now, and told of by `884`.
- [ ] One failure doesn’t end the run for the rest, and no workspace is claimed twice while its publish goes on.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
