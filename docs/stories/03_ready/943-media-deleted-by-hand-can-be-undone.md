# 943 — Media deleted by hand can be undone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a media item I deleted for good to come back as a page does, so that one wrong press doesn't lose a picture and its file.

## Context

Found while building `931`, 2026-12-27, and confirmed in the code. A page deleted for good in Main is a change, and its undo brings it back with all below
it. Media deleted by hand is not recorded (`docs/changes.md` says so), so nothing is there to undo. Its files are removed at once
(`delete` and `emptyBin` in `packages/content/src/media-operations.ts`). Media deleted by a workspace's publish does come back (`931`).

Files of media deleted by a workspace's publish are never removed, so they take up space for good.

**Decided** (2026-12-28): files are kept for 30 days, a setting, whether the media was deleted by hand or by a workspace's publish. After that an undo can't bring the
media back, and says so.

## Plan

1. **The delete is recorded** as a page's is (`931`): one item, a folder with all below it, the bin emptied at once and in chunks.
2. **Its files move to a held place** that no `/media/` address reaches, with when they go; the undo moves them back.
3. **A daily job** deletes held files whose time is up, on one server. Files a publish deleted before the upgrade are given the same time from the upgrade on, and
   only those that no item, page or version still names.
4. **Deleting them at once,** from the back office and the command line, then the docs. It is called **Delete permanently**, and the command’s flag is `--permanently`, as in `1036`.

A store that serves its files itself, such as a public bucket, serves a held one to whoever knows its new place. That place isn't guessable, and the docs say so.

## Acceptance criteria

- [ ] A test shows the fault first.
- [ ] Deleting media for good in Main is a change: one item, a folder with all below it, and the whole bin, from the back office, `crombolo` and the API.
- [ ] Undoing it brings each back where it was, or in the bin if it was there, with its file, its versions, its names in each language and who may see it. What can't come back is named.
- [ ] A deleted item's file isn't served to anybody while it is kept.
- [ ] The files go after the time decided, or at once when somebody asks for that. The undo then says that they are gone before it does anything.
- [ ] *Changes* and `crombolo changes` list it, for those who may open it.
- [ ] `crombolo revert` undoes it, here and with `--profile`, run by a test. A command deletes the held files at once.
- [ ] Media deleted by a workspace's publish has its files kept for the same time, then deleted.
- [ ] `docs/changes.md` no longer says that it isn't recorded, with tests on SQLite and Postgres and release notes.
