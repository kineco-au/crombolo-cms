# 1315 — Housekeeping of media files holds no transaction while it deletes

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who works on a site while it clears old files, I want that clearing to hold nobody up.

## Context

Found with story 1314. Two pieces of housekeeping delete files in the store while a transaction is open. On SQLite everyone else waits meanwhile, and is answered busy after 15 seconds without a statement. On Postgres the transaction is ended after 60 seconds without one.

- **Clearing the files held for workspaces that are gone** (`sweepStaged`, `packages/server/src/staged-media.ts`): under the media lock, a list and then a delete for each file, with no statement between them.
- **Removing media files that no save kept** (`removeUnsavedMedia`, `packages/server/src/placed-media.ts`; by reading): deletes for each file, with statements between them, under the locks of media and content.

A third leaves files behind. **A page's uploaded file that no saved version names** (`removeUnnamedFileObjects`, `packages/server/src/file-items.ts`) is removed only where the setting for clearing old versions is on. Where it is off, one left by a server that stopped between the copy and the commit stays for good, and so does one of a save refused inside somebody else's transaction (story 1314). Nobody can find such a file.

The first two need their lock while they delete, as a save or a staging under way may be about to name the file. Neither needs a transaction for it.

## Acceptance criteria

- [ ] A page's uploaded file that no saved version names is removed whatever the setting for clearing old versions, once it has gone unnamed for so long that no save can still be about to name it. The first test: a server stopped between the copy and the commit, with that setting off, leaves no file. It fails today.
- [ ] Each of the other two asks the database what may go in a transaction that is closed before the first delete, and deletes under its lock. What goes is a function of what was read, with a table of cases.
- [ ] With a store made slow and several files to clear, another request on SQLite is answered meanwhile. It fails today.
- [ ] A file that a staging or a save under way is about to name is never deleted.
- [ ] One whose lock is lost part of the way stops there, as now, and the next run goes on.
- [ ] Where story 1314's test of calls of a store inside a transaction is in, neither is in its list.
- [ ] No command is added: both run by themselves, and `crombolo health` says nothing new.
- [ ] SQLite and Postgres.

## Known limits of 0.118.0

Provisional words, for the release notes once they are approved:

> On SQLite with media in a remote store, clearing away files that nothing uses holds other requests up while it deletes them (1315).

By reading, not tried. The wait is new in 0.118.0, as a transaction on SQLite has the connection alone since story 1263. On a local disk it is milliseconds. With a remote store the others wait as long as the deletes take, and are answered busy after 15 seconds. Nothing is lost.

**Also new in 0.118.0:** a save with an uploaded file that is refused inside somebody else's transaction can leave a file that nothing names (story 1314). A media file's is removed within the hour. A page's stays where clearing old versions is off. A server stopped in the middle of such a save could leave one in earlier releases too.
