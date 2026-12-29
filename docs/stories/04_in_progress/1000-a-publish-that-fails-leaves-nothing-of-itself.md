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

- [x] A test shows each fault first, committed failing.
- [x] A write that fails at any file leaves every file as it was, for a publish and for an undo.
- [x] A publish that was made is answered as made. What couldn’t be done after it is said, done later and logged, and the rest still runs.
- [x] Undoing a change whose publish was never finished leaves no file of it, whenever recovery runs.
- [x] A commit whose answer was lost is asked about before anything is put back.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/publish-whole-or-nothing.test.ts`): each fault, as read.

- A stylesheet that couldn't be written failed the publish with a server error and left the one written before it live. An undo did the same.
- With the schema store out of reach the publish was made and answered as a server error, and the page's redirect was never made. Undone after that, or by another server before a stopped publish was finished, its files came back at the next recovery.
- A commit whose answer was lost, for a publish and an undo, put the files back though the database had it.
- Comparing the files with the site's list while a publish was half written recorded a change made outside the back office.

**Files put back** (`writeOut` in `workspace-schema.ts`, `MergeUndo` in `workspace-merge-run.ts`): each write notes what was there before it is made, and puts back all of them when one fails, but none somebody has changed since. `MergeUndo` tries every one, and tells the note of files
(`publish-journal.ts`) how it ended: over, something to follow, or something to put back.

**After the commit** `follow` (`node-operations.ts`) runs each thing by itself, logs what fails and keeps it for `finish`, which the scheduled workspaces' minute runs. An undo uses the same one. What waits is held in memory. If the server stops first, the files, the schema store and
the media are still finished from their notes; a redirect or a carried approval that had failed is not.

**A lost answer** (`madeAfterAll`): asked only once everything was written, since only the commit can have failed then.

**The stop points** `publish:all-written` and `publish:committed` are reached by every publish.
