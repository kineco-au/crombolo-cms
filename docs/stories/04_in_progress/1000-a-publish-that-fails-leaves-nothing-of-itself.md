# 1000 — A publish that fails leaves nothing of itself

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who publishes a workspace, I want it to be all live or not at all, and to be told which, so that I know what to do next.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **A file that can’t be written** (a full disk, one the server may not write) stops the writing partway. How to put files back is noted only once all are written, so those already written stay live, and the journal that could have mended them is removed (`writeOut` in `packages/server/src/workspace-schema.ts`, `keep` in
  `packages/content/src/workspace-merge-run.ts`). The answer is that it failed. Undoing a change writes files the same way.
- **A fault after the database commits,** such as a schema store that can’t be reached, is answered as a failed publish though it was made. What follows a publish isn’t done. If the change is then undone, the next recovery writes its files back.
- On Postgres, a connection lost as it commits puts the files back without asking whether the publish was made (not settled by reading).
- Files another publish has half written may be recorded as changed outside the back office (`reconcile` in `node-operations.ts` isn’t under the lock).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A write that fails at any file leaves every file as it was, for a publish and for an undo.
- [ ] A publish that was made is answered as made. What couldn’t be done after it is said, done later and logged, and the rest still runs.
- [ ] Undoing a change whose publish was never finished leaves no file of it, whenever recovery runs.
- [ ] A commit whose answer was lost is asked about before anything is put back.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
