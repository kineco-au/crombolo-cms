# 952 — A server stopped halfway leaves a sound site

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 940

## Story

As someone who runs a site, I want a server that stops in the middle of something to leave the site whole when it starts again, so that a crash or a deploy at the wrong moment costs nothing.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. What is written to the database is in a transaction, and files are not. A workspace’s publish notes
its files first, so that the next start finishes them (`788`, `publish-journal.ts`). Nothing tries the rest: media files placed or removed around their
transaction, an import’s staging, a backup, an undo, an upgrade’s migrations, and a background job with part of its work done.

**Decided** (2026-12-28): both ways. Named points, tried every time, on every push; a real server killed at moments chosen by a seed, on release builds, which finds
points nobody named.

## Plan

1. **Named points** are handed to the server by a test, as its database is (`options.server` in `tests/support/harness.ts`). No setting turns them on, so
   a site can’t.
2. **What writes files outside the database first:** media, an import’s staging, a backup and a restore, an upgrade. Then each kind of background job.
3. **After each stop:** started again, the site answers and the damage check of `940` finds nothing. Committed failing, then fixed by cause.
4. **The random kills,** from a seed that a failure prints, with a script that runs a seed again.

## Acceptance criteria

- [x] A server is stopped partway through each of: a page’s publish, a workspace’s publish, an import and a replace, an undo, a media upload and delete, emptying the
      bin, a backup and a restore, an upgrade, and each kind of background job.
- [x] Started again, the site answers, the work is finished or not begun, and the damage check of `940` finds nothing. A file without its item, or an item without its
      file, is damage.
- [x] A page renamed as the server stops still redirects from its old address (found by `942`: the redirect is written after the publish has committed).
- [x] The same with a second server running throughout, on Postgres.
- [x] What can’t be made whole by itself tells the person what to do, and `crombolo health` says so until it is done.
- [x] The tests are committed failing before any fix. Every fault found is fixed in 0.117.0, here or in a story of its own.
- [x] No new `crombolo` command, unless a repair needs one. `docs/testing.md` says how a stop is added, with tests on SQLite and Postgres.

## Implementation

**What the tests showed first** is in each line below. `1064`, an import's undo, was the first case, and this uses its way: what is left to do is noted in the transaction of the work, in `key_value`, and the next start does what is noted.

- **Redirects** (`packages/server/src/redirects.ts`): a page renamed or moved, a workspace published with one, and a change of how addresses are made, stopped after the commit, left the old address a 404. The addresses are noted with the change
  (`Crombolo.RedirectsToRecord:<id>`, `Crombolo.AddressesToRedirect`) and recorded at the next start of any server.
- **Media** (`media-files.ts`, `placed-media.ts`): an upload stopped before its item was saved left its file for good, public and named by nothing. Each file is noted beside its upload before it is placed. The next start, and a running server
  each hour, removes those no item, page or form entry names. Files of deleted media were noted already (`961`), and left until something else was deleted; each start does them now.
- **Jobs** (`owner-jobs.ts`): each kind on media is done again after a stop, and is done once. Restoring from the bin a second time was a failed job; it is taken for done, as deleting was.
- **An import and a replace** (`import-finish.ts`): stopped after the content was in, the site had pages of types whose files weren't there. Stopped before, the files it had staged and placed stayed. The plan of what follows the content is in the import's folder before
  anything else is written, and the content's transaction notes it. Finished or taken back at the next start, and by a running server within a minute.
- **A backup and a restore** (`backup.ts`): a backup stopped as it was written was listed as one, and `restore --last` took it. It gets its name once it is whole. A restore stopped halfway left the database of one time with the files of another, and the site started on it.
- **A restore that fails** kept the site from starting even where it had written nothing, as when another held the database. It leaves the site as it was then. Tried so, one on SQLite with
  no server *seen* running replaced the file under a server that was writing to it: it now waits for the writer, and is refused where they go on.
- **On Postgres** no test of a backup or restore had run locally, as the test image had no `pg_dump`: `docker/Dockerfile.cms` has it. CI's runners had their own.
- **With a second server:** one that runs on through a restore serves what the database holds by then, and only one that starts refuses. One of the same release that starts beside an upgrade
  waits for it, and ends it once it is killed.
- **An upgrade** went on from the step it was in, with no fault found: a step, its state and its row in the ledger are one transaction.
- **A page's and a workspace's publish, and undoing a change** had no fault but the redirects: `788` and `1000` had done the rest.
- **Who is still at it** (`work-mark.ts`): host, process and start time, as SQLite's locks hold within one process. A process that is gone, or one of another host after an hour, is taken for stopped.
- **What a person has to do:** run a stopped restore again. The site refuses to start until then and says so. An import or an undo whose folder is on another server's disk waits for that server. `crombolo health` names each, under “Work cut short”.
- **Random stops:** `bun run test:stops`, `tests/sequences/stops.sequences.ts`. `docs/testing.md`, “A server stopped at a point”, says how both are added to.

**Limits.** The minute-by-minute finishing is for imports and undos alone: redirects of a server that never comes back wait for any other server's next start. The job of a translation service isn't among those stopped, as it calls a service outside the site.

No operation is added, so nothing joins the pairs and sequences of `938`. `packages/schema/src/sync.ts` is touched for one option (`redirects`).
