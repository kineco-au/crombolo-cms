# 1015 — What is copied or put back in Main is a change like any other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a copy, or an earlier version put back, listed among the changes, so that I can undo it.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

- **Copied** in Main, a page is in no change (`SAVES` in `packages/server/src/content-events.ts` lacks `copied`; by reading, `rolledBack` too).
- **Media restored from the recycle bin in Main** is in no change either, so a site that takes this one’s changes never gets it back. Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with media folders: `PUT /recycle-bin/media/{id}/restore` answers 200 and nothing new is listed to pass on. A page’s is recorded (`restored` in `placeInChange`, `content-events.ts`). Library items and folders were not tried. Not yet reproduced here.
- **Binned by hand in Main and undone,** a page goes last among its siblings, though `docs/changes.md` says it goes back to its place (`content-events.ts`, about 253). One of the sequences of `934` fails on it.

**Deleted too,** found by the sequences run for `1021`, 2026-12-29: a page deleted by hand in Main while a workspace moves one in beside it goes last when that is undone. Kept as *deleted beside what a workspace moves, then undone*, on the waiting list.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A copy, with those below it, and a version put back are each a change that names who made it and can be undone, for pages, media and Library items.
- [ ] Media, a media folder, a Library item or a Library folder restored in Main is a finished change: announced once, carried to another site with its file, its place and what is below it, and undone like others.
- [ ] A test fails for any write to an item of Main that is in no change.
- [ ] What was binned by hand goes back to its place when that is undone.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
