# 960 — A published change keeps its media files

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who publishes a change that brings pictures, I want them to arrive whatever else the site is doing, so that no page goes live with a file missing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A staged change’s files are held apart and copied live once its publish has committed (`promoteStaged` in `packages/server/src/staged-media.ts`, called in `node-operations.ts`). `sweepStaged` deletes the held files of every workspace that isn’t open, on
any server and under no lock.

- **One just published isn’t open:** another publish or staging while its files are copied deletes the rest, and the copy passes over them unsaid. So does a server stopped before the copying is done, as
  nothing finishes a publish made by hand.
- **One being staged again isn’t there yet:** its files are held before its transaction commits, so another server’s sweep deletes them.

The files are then nowhere on the site.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] No sweep deletes a file that a published workspace has yet to make live, or that a staging under way has just held, on one server or two.
- [ ] A server stopped at any point after the commit has every file live once a server is up, for a publish by hand, scheduled, approved or in a release.
- [ ] A held file that can’t be found is an error in the log and named by `crombolo health`, never passed over.
- [ ] Files of refused and discarded workspaces still go.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
