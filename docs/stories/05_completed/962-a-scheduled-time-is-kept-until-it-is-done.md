# 962 — A scheduled time is kept until it is done

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page to come down when I said, even if the site couldn’t write at that minute, so that nothing stays public past its time.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

A due time is deleted before the publish or unpublish is tried, and never put back (`runScheduledPublishing` in `packages/server/src/jobs.ts`, `claimSchedule`). It is lost when editing is paused, when an older server that may no longer write claims it during a deploy,
and when a lock can’t be had in time, which also ends the rest of that run. `docs/operations.md` says that a worker behind the database leaves its jobs for one that is current: nothing does that. Scheduled workspaces keep theirs (`isBusy` in
`workspace-go-live.ts`), though a claim there isn’t renewed, so a publish that takes over five minutes can be claimed twice.

`884` says that a schedule was refused.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A time that can’t be acted on because the site can’t write now is kept and tried again each minute, for pages and Library items, live and coming down.
- [x] A server stopped partway leaves the time, or the thing done.
- [x] A server behind the database claims nothing it may not write.
- [x] One refused for a reason that won’t pass is as it is now, and told of by `884`.
- [x] One failure doesn’t end the run for the rest, and no workspace is claimed twice while its publish goes on.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/scheduled-times-kept.test.ts`): each fault, as read, for pages and Library items. Editing paused, a server behind the database, a busy page and a server stopped as it began each lost the time. A busy page's error ended the run, so the next
page's and the Library's waited. A page that couldn't go live at its time would also have been taken down first and published after. A second server published a workspace whose first server was still at it five minutes on.

**The time goes with the publish.** `claimSchedule` runs first in the transaction that publishes or unpublishes (`first` on the operations and the Library's port), so both stand or neither does. A refusal says `passing` where the site can't be written to; that and an error leave the time, and hold
back what is due after it for the same page. Any other refusal gives it up (`meetSchedule` in `jobs.ts`), which `884` will tell of.

**A server that may not write** looks at no times at all. One behind the database claims no job of the site's, a bundle's or Crombolo's own (`behind` in `owner-jobs.ts`); scheduled workspaces did this since `927`. E-mails and webhooks write no content, and go on.

**An error that isn't the site being busy** is logged each minute until it is put right, as nothing tells one that passes from one that won't.

**A claim on a scheduled workspace or release** is renewed each minute (`keepingClaim` in `workspace-go-live.ts`).
