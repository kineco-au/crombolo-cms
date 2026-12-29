# 1001 — A server that is behind says so and catches up

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who runs a site on several servers, I want none of them to publish from old files or serve old pages, so that a restore or a deploy leaves them all alike.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

- **After a restore** a server left running serves the pages from before it, until the database’s count passes the one it had or it is restarted (`#catchUp` in `packages/server/src/schema.ts`). `crombolo restore` refuses only while `crombolo start` runs from the same folder. `docs/operations.md` says that others are to be stopped by hand, and nothing names them, though the
  database lists the servers in use.
- **Publishing types from old files** (not settled by reading): whether a server is behind is asked before it waits for the schema lock, and not under it. One with its own disk could publish over types another has just published, and retire what that added.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A database put back under running servers, by `crombolo restore` or by the host’s own tools, has each of them serving what it holds within a minute.
- [x] `crombolo restore` names the servers still running and asks before it goes on, with an option for scripts.
- [x] A test with two servers, each with its own disk, publishes types from both at once: neither loses what the other added.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** `tests/database-put-back.test.ts`: two servers whose database was put back both went on serving what was published since, and so did they where the count had reached the old one again. Neither heard what other servers said afterwards, and one that a breaking upgrade had passed
held for good. `tests/types-from-two-servers.test.ts`, with the gate of `1028` turned off: the second server's publish went through, and **the type the first had just added was gone from Main**. With `1028`'s gate it was refused already. `tests/backup.test.ts`: `crombolo restore` named nobody.

**A server knows its database was put back** (`#wasPutBack` in `packages/server/src/schema.ts`) where the count went down, or the newest instruction it read isn't there as it read it. That row is read by every poll anyway, so nothing more is asked of the database. It then starts over: the pages are built again and served though
their checkpoint is lower (`PublishedCache.putBack`), the media cache is emptied, and settings, extensions, views and open back offices are told. A server holding because a later release had passed it serves again. An idle site whose old instructions are pruned as a new one is written looks the same, and costs one rebuild.

**`crombolo restore`** finds the servers by watching (`serversRunning` in `packages/server/src/backup.ts`): one whose row in `server` moves on is running, however its clock stands, and one stopped a minute ago isn't named. `--yes`, which was there, is the option for scripts.

**SQLite under a running server** (`putBackSqlite` in `packages/data/src/database.ts`): the backup is written into the database in one transaction, as Postgres's is, where the file was replaced and its write-ahead log deleted beneath whoever had it open. With no server running the file is replaced as before, which also works where
the old one is damaged. A person who copies a file over it by hand still has to stop the server first: SQLite has no way to notice.

**Publishing types** asks whether the server is behind under the schema's lock (`workspace-schema.ts`), so one that goes live by its time asks too. A request was asked already (`1028`). A server refused so is behind until it is deployed again, as before.
