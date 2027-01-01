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

- [x] A test shows the fault first.
- [x] Deleting media for good in Main is a change: one item, a folder with all below it, and the whole bin, from the back office, `crombolo` and the API.
- [x] Undoing it brings each back where it was, or in the bin if it was there, with its file, its versions, its names in each language and who may see it. What can't come back is named.
- [x] A deleted item's file isn't served to anybody while it is kept.
- [x] The files go after the time decided, or at once when somebody asks for that. The undo then says that they are gone before it does anything.
- [x] *Changes* and `crombolo changes` list it, for those who may open it.
- [x] `crombolo revert` undoes it, here and with `--profile`, run by a test. A command deletes the held files at once.
- [x] Media deleted by a workspace's publish has its files kept for the same time, then deleted.
- [x] `docs/changes.md` no longer says that it isn't recorded, with tests on SQLite and Postgres and release notes.

## Implementation

**The fault first.** `tests/media-deleted-for-good.test.ts` failed throughout: the deletion was in no change, and the publish left the file at its address. The pairs of `tests/operation-pairs-media-published.test.ts` failed once they were off the waiting list, with *delete is in no change*. `WAITING` is empty now.

- **Recorded** by the media operations inside the deletion's own transaction (`removed` of `createMediaEventSink`), so the back office, the Management API, a background job and `crombolo` all do it. Emptying the bin in parts keeps one change open until the last part.
  What a change had moved to the bin is kept in that change, as a page is, and not in a second one. What a member, an extension or the site's own code deletes is in none, and its files go at once.
- **On the command line in a site's folder,** where nothing done to media was recorded, a deletion for good now is: whoever is signed in made it, or the command line itself.
- **The files** go to `.deleted/<uuid>/` in the store (`packages/server/src/deleted-media.ts`, `kept-files.ts` in `@crombolo/data`), said in `key_value`, so no migration. The deletion notes them as it did (`961`), a publish that deletes media does too, and the job every hour finishes what was cut short.
  They are copied back for an undo and kept until their time all the same, so dropping the workspace an undo was held in loses nothing.
- **A server stopped while copying** leaves the start of a file, as the store on disk doesn't write at once. That was taken for the whole: the original was deleted, or half a picture was left at its address. A copy that is shorter than its source is made again now (`#copied` in `media-files.ts`).
  The longer of the two is always the whole one, as a file never changes at its address, so half of one never replaces the whole in either direction. Taking a file away that an undo had put back (`putAway`) goes the same way, where it deleted it because something was kept.
  `tests/media-deleted-for-good.test.ts` stops a store halfway in both directions, and then finishes, undoes or takes away again: three of its four tests failed first, each serving 5 bytes of the file.
- **Versions** are kept with the item and made again one by one, each with its date, author and mark. A workspace holds no versions of Main's, so an undo there says that they aren't back.
- **What earlier publishes left behind** is found in the changes that deleted media, once for each site.
- **At once:** `crombolo recycle-bin empty --media --permanently`, here and with `--profile` (capability `recycle-bin-permanently`). `CROMBOLO_DELETED_MEDIA_DAYS` sets the days, 30 when not given.

**Left for `1036`:** the box *Delete permanently* in the back office's confirmation, which that story describes for pages, media and the Library together. Until then the back office always keeps the files for their time.

**Where it meets other work:** `filesToDelete` and the end of a publish in `node-operations.ts` (`media.finishDeleting` after `putHeldFilesLive`) are beside what puts a publish's own files live.

**Tests:** `media-deleted-for-good`, `media-deleted-for-good-cli` (in a site's folder and with `--profile`), `undo-deletion-whole-branch`, `media-language-stores` (S3 and Azure) and the pairs of media in Main, on SQLite and Postgres.
