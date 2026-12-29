# 1028 — What is restored or paused as it is deleted stays

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I just restored to stay, so that somebody else’s click doesn’t delete it for good.

## Context

Found while `961` and `962` were built, 2026-12-29. The first two were shown with throwaway tests. The third is from reading alone: reproduce it first, and say so if it doesn’t hold.

- **A page restored as it is being deleted from the bin is deleted anyway.** Whether it is in the bin is asked before the lock is had (`delete` with `fromBin`, and `deleteFromBin`, in `packages/content/src/operations.ts`). `961` put the same right for media.
- **Media can be moved to the bin while editing is paused:** a queued job did it after `pauseWrites`. `docs/operations.md` says that every editor’s write asks first.
- **A queued move or restore of media** may use up its five tries during a pause and fail for good, and deleting for good (`DocumentRepository.delete`) may not ask whether editing is paused.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A page or Library item restored while it is being deleted stays, with what is below it, for one and for the whole bin.
- [ ] Nothing an editor does writes while editing is paused, in Main or in a workspace, at once or as a job. A test goes through every operation of `938`.
- [ ] A job that meets a pause waits until it is over, and doesn’t count it as a try.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
