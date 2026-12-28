# 960 — A published change keeps its media files

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who publishes a change that brings pictures, I want them to arrive whatever else the site is doing, so that no page goes live with a file missing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

A staged change’s files are held apart and copied live once its publish has committed (`promoteStaged` in `packages/server/src/staged-media.ts`, called in `node-operations.ts`). `sweepStaged` deletes the held files of every workspace that isn’t open, on
any server and under no lock.

- **One just published isn’t open:** another publish or staging while its files are copied deletes the rest, and the copy passes over them unsaid. So does a server stopped before the copying is done, as
  nothing finishes a publish made by hand.
- **One being staged again isn’t there yet:** its files are held before its transaction commits, so another server’s sweep deletes them.

The files are then nowhere on the site.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] No sweep deletes a file that a published workspace has yet to make live, or that a staging under way has just held, on one server or two.
- [x] A server stopped at any point after the commit has every file live once a server is up, for a publish by hand, scheduled, approved or in a release.
- [x] A held file that can’t be found is an error in the log and named by `crombolo health`, never passed over.
- [x] Files of refused and discarded workspaces still go.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/published-media-kept.test.ts`): both faults, as read. Another publish while the files were copied left two of three nowhere. A server stopped after the commit lost all three, by hand, scheduled, approved and in a release, and the next publish
deleted them. Another server's sweep took the file of a staging that hadn't committed.

**A note in the publish's own transaction** (`noteToPutLive`, `Crombolo.MediaToPutLive:<workspace>` in `key_value`, no migration) lists what the workspace holds. `putHeldFilesLive` copies each file under the media tree's lock and ticks it off, then deletes the held copies, then drops the note, so it can stop anywhere
and be begun again by any server. Servers do as they start (`core.ts`), and each minute with the scheduled workspaces (`finishPuttingLive`).

**The sweep** leaves whatever has a note. A published workspace without one was published before 0.117.0: its files are put live, not deleted. For a workspace it can't find it looks again in a transaction under the media tree's lock, which a staging holds until it commits. A sweep that fails is said in the log and never fails
the publish or staging it follows.

**A lost file** keeps its place in the note with what was live there when it was missed, so the health check can tell when another has been put there. It is forgotten too once nothing on the site names it. It is said by the existing Media storage check.

**The stop points** (`packages/core/src/stop-points.ts`, `tests/support/stopped-at.ts`) are for `952` too: `docs/testing.md`, "A server stopped at a point".
