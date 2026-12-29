# 1028 — What is restored or paused as it is deleted stays

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I just restored to stay, so that somebody else’s click doesn’t delete it for good.

## Context

Found while `961` and `962` were built, 2026-12-29. The first two were shown with throwaway tests. The third was from reading alone, and holds (Implementation).

- **A page restored as it is being deleted from the bin is deleted anyway.** Whether it is in the bin is asked before the lock is had (`delete` with `fromBin`, and `deleteFromBin`, in `packages/content/src/operations.ts`). `961` put the same right for media.
- **Media can be moved to the bin while editing is paused:** a queued job did it after `pauseWrites`. `docs/operations.md` says that every editor’s write asks first.
- **A queued move or restore of media** may use up its five tries during a pause and fail for good, and deleting for good (`DocumentRepository.delete`) may not ask whether editing is paused.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A page or Library item restored while it is being deleted stays, with what is below it, for one and for the whole bin.
- [x] Nothing an editor does writes while editing is paused, in Main or in a workspace, at once or as a job. A test goes through every operation of `938`.
- [x] A job that meets a pause waits until it is over, and doesn’t count it as a try.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** `tests/restored-as-deleted.test.ts`: a page restored as it was deleted from the bin went, with what was below it, by itself and among several. The whole bin, and the Library's items and folders, were right already, as those are read
under the lock. `tests/writes-while-paused.test.ts` goes through every operation of `938` (`OPERATIONS` and `TYPE_OPERATIONS` in `tests/support/operation-*.ts`) with editing paused and compares every row of the database: pages, media and the Library could be binned and deleted for good, and in a
workspace undone; every operation on types was done, in Main and in a workspace; Library folders took anything. Putting media in order, restoring it and moving a Library item were refused as a server error. `tests/jobs-wait-out-a-pause.test.ts`: the third lead holds. A queued bin or deletion of media was
done during the pause, and a queued move or restore failed for good after its tries.

**Deleting from the bin** asks again under the lock whether each page is still there. One that isn't stops the request (400, *not in the recycle bin*), and nothing it named is deleted.

**Every write asks** (`assertNodeMayWrite`), in two places:

- the `commit` of the page, media and Library operations, so a job, a command and an extension's code ask too;
- **each request that isn't a read** (`asEdit`, `packages/data/src/editing.ts`): as it gets the lock on the schema, pages, media or the Library, before it has read anything there. Types, templates, a workspace's files and undoing take one of those. Asked under the schema's lock, it also refuses a server
  that fell behind while it waited (`1001`). The Management API's checks and uploads (`allowed` in `locked-writes.ts`) are not asked. A content route of the back office's own API is asked as it arrives too, as some take no lock (`pluginGate`).

Undoing a page in a workspace is now one transaction under the page tree's lock. Nothing asks of an upgrade, a restore, a sync at start-up or what a command does to types: they run during a pause.

**Refused** is a 409 naming the reason, wherever it is met.

**A job that is refused so** goes back to the queue with its try given back, whichever job it is, and the server that met the pause leaves it until the pause is over (`notingRefusedWrites`, `createJobRunner`). It holds up no other job. It then runs from its start. A large move isn't queued at all during a pause. A
translation service is asked for nothing that couldn't be put in place.

**Left as they were:** sharing a workspace, sending it for approval and approving it, comments, members, users and settings are not content, and are not refused.

An answer to a conflict with a linked site goes on answering 503 `editing-paused`, as story `860` has it: the asking in `server.ts` leaves the two addresses that answer conflicts to the checks they make themselves. A server behind its database still opens a workspace, from Main as the database has it (story `558`); a pause refuses it. What a request leaves the server to finish isn't asked about: taking away a workspace that it opened itself, as it is refused (story `860`), and putting the media files of a publish already done live.
