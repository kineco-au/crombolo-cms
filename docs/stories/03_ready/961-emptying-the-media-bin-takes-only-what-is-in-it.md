# 961 — Emptying the media bin takes only what is in it

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a picture I took back out of the recycle bin to stay, so that somebody emptying the bin at the same time doesn’t delete it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Above 5,000 items a job empties the bin a part at a time (`emptyInChunks` in `packages/content/src/media-operations.ts`). It reads what is in the bin once, at its start, and deletes by id without asking whether each is still there. A picture restored meanwhile
is deleted for good, with its file. A folder is deleted alone, and what was in it is left with no parent. The way for a smaller bin reads it before it has the lock. Pages read theirs inside the transaction.

Stopped between a part’s commit and its files, those files stay for good, listed nowhere.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What is restored while the bin is being emptied stays, with its file and what is below it, for one item, a folder and one inside a binned folder.
- [ ] The same for `crombolo recycle-bin empty` and for deleting one item.
- [ ] Files left by a job that stopped are deleted when it goes on.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
