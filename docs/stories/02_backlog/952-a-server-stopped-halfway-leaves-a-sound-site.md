# 952 — A server stopped halfway leaves a sound site

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 940

## Story

As someone who runs a site, I want a server that stops in the middle of something to leave the site whole when it starts again, so that a crash or a deploy at the wrong moment costs nothing.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. What is written to the database is in a transaction, and files are not. A workspace’s publish notes
its files first, so that the next start finishes them (`788`, `publish-journal.ts`). Nothing tries the rest: media files placed or removed around their
transaction, an import’s staging, a backup, an undo, an upgrade’s migrations, and a background job with part of its work done.

**To decide when it is planned:** how a server is stopped: at named points, by a switch only tests can turn on, which tries every point each time, or a real
server killed at moments chosen by a seed, which finds points nobody named. Both can be had.

## Acceptance criteria

- [ ] A server is stopped partway through each of: a page’s publish, a workspace’s publish, an import and a replace, an undo, a media upload and delete, emptying the
      bin, a backup and a restore, an upgrade, and each kind of background job.
- [ ] Started again, the site answers, the work is finished or not begun, and the damage check of `940` finds nothing. A file without its item, or an item without its
      file, is damage.
- [ ] The same with a second server running throughout, on Postgres.
- [ ] What can’t be made whole by itself tells the person what to do, and `crombolo health` says so until it is done.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] No new `crombolo` command, unless a repair needs one. `docs/testing.md` says how a stop is added, with tests on SQLite and Postgres.
