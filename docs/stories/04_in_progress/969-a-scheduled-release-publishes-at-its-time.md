# 969 — A scheduled release publishes at its time

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who schedules a release, I want what I agreed to when I scheduled it to hold at its time, so that it goes out.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Scheduling a release asks whether a draft in Main may go live with it. The agreement is written with the draft’s name, then filtered out as it is stored (`packages/server/src/releases.ts`, `namesDraft`). At its time the draft isn’t agreed to, so the release isn’t published, and
scheduling again does the same. Only a member with no approval is affected. It came of `817` and `842` together.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A release scheduled with that agreement is published at its time, if the draft is the one agreed to.
- [x] A draft saved since is still not agreed to, and is said, as `842` has it.
- [x] The same for members with an approval, and for a workspace scheduled alone.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** All as read, and two more of the same kind. In `tests/scheduled-release-drafts.test.ts`, 7 of 10 failed on the code before: a release's agreement was gone by its time, for a member with an approval too.
Scheduled again it failed again. A workspace scheduled alone on its approval was refused, as the approver's agreement to the draft was left out as the time was set. And a release that agreed to a deletion that had grown since
its approval was not published either.

**Storing it.** A release keeps for each member what `options.agreed` makes of all that was agreed to: each draft and loss that member has, as it is now (`packages/server/src/releases.ts`). The filter `817` left is gone.

**On an approval,** what is published with is what the approvers agreed to and what was agreed to as the time was set (`approvalOf` in `workspace-requests.ts`). Setting a time alone starts from the approval's own, now `agreed`,
so what an earlier time held isn't carried to the next.

**Stored before the upgrade:** the agreement was never written, so the release is scheduled again. No migration.
