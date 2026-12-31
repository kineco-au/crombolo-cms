# 1144 — A restore keeps servers and other restores off for all of the time it runs

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1136

## Story

As someone who runs a site, I want nothing to start on it or restore over it while a restore runs, so that it never ends part one site and part another.

## Context

Seen while `1136` was built, 2026-12-30, and read from the code: none was tried. 0.117.0 refuses to start a server while a restore's note is there. What is left:

1. The note is written after the restore has taken its backup of the site as it is, so a server that starts during that backup isn't refused.
2. A server whose `backups/` is a folder of its own, as on another machine with one Postgres between them, never sees the note.
3. Two restores started together aren't refused, and each writes over the other's note.

Beside it, in the publishing request (`1135`): a dry run doesn't say that the blueprint a page is started from has been deleted, though the save refuses it; and a blueprint's id that isn't a UUID may be answered on Postgres with a server error, there and in the `Crombolo-Blueprint` header (`1010`).

## Plan

**What is so today** (`restoreBackup` in `packages/server/src/backup.ts`, as `1136` leaves it). The note is written only once the backup is unpacked and the site as it is has been backed up. It is a plain write, so a second restore overwrites it. `createCore` looks for it before it opens the database, in its own `backupsDir` alone.

**In order**

1. **The note comes first,** written so that it fails where one is there, with the backup's name, when it began and its work mark. The name of the backup taken before is added once there is one. A note whose process is still at work refuses the second restore. One whose process is gone is taken over, as a stopped restore is run again now.
2. **For servers with another backups folder:**
   - **Postgres:** a connection of its own holds an advisory lock in an open transaction for all of the restore, with the transaction's idle limit off. `pg_restore` replaces every table, so a row wouldn't last. The connection's `application_name` carries the backup's name, and its start is when it began. A server takes the same lock, shared, before it migrates or reads anything, and lets it go once it is in the list of servers. A second restore can't take it, and says what holds it.
   - **SQLite:** the same note beside the database file as well, as that is what the servers share.
3. **Then the servers are looked for,** as now, so that one which began just before is seen.
4. **Health** lists the restore, from either place.

A restore on another machine that is killed lets the lock go. `pg_restore` is one transaction, but the tables the backup hasn't are dropped before it, so the old database may lack those. The note still stops servers with the restore's own folder. One elsewhere can start: `docs/operations.md` says to run the restore again first. A server of 0.117.0 heeds the note and not the lock.

**The publishing request, a commit of its own:** a dry run asks what `blueprintGone` (`packages/content/src/operations.ts`) asks at the save. An id that isn't a UUID is a 400 in `publishing.ts` and where `handlers/document.ts` reads the header, before the database is asked.

**Tests, failing first:** `tests/restore-cut-short.test.ts` (a server started during the first backup, two restores at once, a second backups folder) and the publishing request's file, on both databases.

After `1136` is in `main`. It shares nothing with `1097` but the line in health.

## Acceptance criteria

- [x] A test shows each first, or shows that it can't happen, on the database it is about.
- [x] A server is refused from the moment a restore begins until it has ended, whichever folder its backups are in, with the words of `1136`.
- [x] A second restore is refused while one runs, naming it and when it began.
- [x] A restore that was stopped can still be run again, as in `952` and `1136`.
- [x] A dry run of the publishing request refuses a deleted blueprint as the save does, and an id that isn't one is a 400.
- [x] No new `crombolo` command: `restore`, `start` and `health` say it. No operation added, so nothing joins the pairs and sequences of `938`.
- [x] `docs/operations.md`, and release notes.

## Implementation

**What was so, shown first.** With a restore made to wait after its first backup, before the note was written, a server started and served. The tests of a second restore and of another backups folder were written before the fix and are in the same test, which stopped at that. A dry run said that a page could be saved or published where its blueprint was gone, and a blueprint's id that isn't one was answered with 200 there. What the `Crombolo-Blueprint` header did with such an id on Postgres wasn't shown by itself.

**The restore** (`packages/server/src/restoring.ts`, `packages/data/src/restore-hold.ts`)

- `beginRestore` takes the site before anything else is done, and answers what to say where somebody else has it. On Postgres that is an advisory lock in a transaction of a connection of its own; on SQLite an exclusive transaction in a lock file beside the database, `<database>-restoring-lock`. Both let go where the process is killed, so whether a restore runs is known whichever machine it is on. The plan had only a note on SQLite, which can't tell one stopped in another container from one that runs.
- The note is `{backup, before?, by?, locks?}`, on SQLite beside the database too. It has no `before` until the backup is taken: nothing is written until then, so one that was stopped there keeps nobody off. `locks` says that whoever wrote it holds a lock; a note of 0.117 hasn't it, and its process is asked after instead.
- A server takes the Postgres lock shared until it is in the list of servers (`keepRestoresOff` in `createCore`). A restore waits up to 15 seconds for it. On SQLite nothing is taken: the server looks at the note again once it is listed, so either the restore sees the server or the server sees the restore.
- The servers are looked for again once the site is held. The command names those it hadn't named before it asked, and `servers` in `-o json` is what was found then.
- `restore-hold.ts` joins the lock managers that `scripts/check-sql.ts` lets write SQL themselves: advisory locks, `pg_locks` and a transaction's own settings are none of Kysely's.
- `restoreInTheWay(site)` asks the same once, for other work that mustn't open the database (`1230`).
- Bun closes a reserved connection that nothing refers to, and its transaction with it, so what lets the site go refers to the connection. A test collects garbage while a restore holds the site.

**The publishing request:** `startless` in `publishing.ts` asks `blueprintGone` of a dry run that makes a page, in Main and in a workspace. An id is read with `storedUuid`, so one in capitals or braces is taken as before.

**Tests:** `tests/restore-keeps-others-off.test.ts` and `tests/copies-keep-their-rule.test.ts`, on both databases. The restore waits at three points: its backup written, the note complete, and all but done. At each a server and a second restore are refused from its own backups folder and from another, and `crombolo health` names it.
