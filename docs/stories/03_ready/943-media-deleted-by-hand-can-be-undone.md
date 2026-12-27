# 943 — Media deleted by hand can be undone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a media item I deleted for good to come back as a page does, so that one wrong press doesn't lose a picture and its file.

## Context

Found while building `931`, 2026-12-27, and confirmed in the code. A page deleted for good in Main is a change, and its undo brings it back with all below
it. Media deleted by hand is not recorded (`docs/changes.md` says so), so nothing is there to undo. Its files are removed at once
(`delete` and `emptyBin` in `packages/content/src/media-operations.ts`). Media deleted by a workspace's publish does come back (`931`).

**To decide when it is planned:** how long the files of deleted media are kept. Until they go, deleting frees no space, and someone may delete a
file because nobody should have it.

## Acceptance criteria

- [ ] A test shows the fault first.
- [ ] Deleting media for good in Main is a change: one item, a folder with all below it, and the whole bin, from the back office, `crombolo` and the API.
- [ ] Undoing it brings each back where it was, or in the bin if it was there, with its file, its versions, its names in each language and who may see it. What can't come back is named.
- [ ] A deleted item's file isn't served to anybody while it is kept.
- [ ] The files go after the time decided, or at once when somebody asks for that. The undo then says that they are gone before it does anything.
- [ ] *Changes* and `crombolo changes` list it, for those who may open it.
- [ ] `crombolo revert` undoes it, here and with `--profile`, run by a test.
- [ ] `docs/changes.md` no longer says that it isn't recorded, with tests on SQLite and Postgres and release notes.
