# 490 — A bundle's media lands only once it is checked

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the owner of a site, I want a bundle that is refused to leave my media as it was, so that no file is replaced by an import that never happened.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-11.

Media is placed before the import's check, and undoing removes only keys that were new (`bundle-install.ts:888-897`). A key in `media.json` is not tied to anything the bundle carries (`load.ts:557`). A bundle naming an existing key replaces that file even when it is refused, and the plan does not mention it.

## Decisions (2026-12-02)

- **Originals go in the run's backup folder** (asked): `<run>/media/<key>`, beside the
  schema and file backups a run keeps, copied before anything is replaced and cleaned up
  with them. A bucket store's originals are downloaded first; on a site of several nodes
  they are on the node that ran the import, as file backups are.
- **Placing stays before the transaction,** so the database never names a file that is not
  there. What changes is that it can be fully undone, and that the check comes first.
- **A file that is another item's is never replaced.** A key that exists here with other
  bytes is replaced only when the same media item, by its key, names it here already. No
  flag allows otherwise: there is no honest bundle that needs it.

## Plan

1. **Load** (`packages/transfer/src/load.ts`): each `media.json` entry's `node` is a node
   the bundle carries, and its key one that node's values name (`blobKeysOf`, shared from
   `export.ts`). Otherwise a load problem naming the key.
2. **Check, before anything is written** (`packages/server/src/bundle-install.ts`): for
   each carried file whose key exists here with other bytes, the item of that key here
   must name it; otherwise the install is refused, naming the file. Identical bytes are
   left alone and not counted.
3. **The plan** (the dry run and the check's report) lists the media files that would be
   replaced.
4. **Stage:** each file to be replaced is copied to the run's backup folder first.
   `undoStage` puts every one back and removes the new ones, so a refused or failed
   import leaves the store as it was.
5. **Revert** of the run restores the files it replaced from that folder, and says so; a
   run whose backups have been cleaned up says which files it could not put back.
6. **Tests:** a bundle naming a key no carried item owns refused at load; one whose carried
   item names another item's file refused with the file untouched; an import that fails in
   its transaction leaving a replaced file as it was; the plan listing a replacement; a
   revert restoring it; the same bytes not counted as a replacement.
7. **Docs:** `content-transfer.md` (Media, the revert), release notes under Security with
   an upgrade note, the scan report.

Size M rather than S: the revert and the plan are both touched. No migration; the import
and revert run against the database, so the SQLite suite and the integration suite.

## Acceptance criteria

- [x] A refused or failed import leaves every media file as it was, overwritten ones included.
- [x] A media key no carried item owns is a load problem.
- [x] The plan lists media files that would be replaced.
- [x] A revert restores the files a run replaced.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **Load** (`packages/transfer/src/blob-keys.ts`, `mediaOwnershipProblems`): each
  `media.json` entry's node is one the bundle carries, whose values name the key
  (`blobKeysNamed`, which the export now shares). A sealed bundle is held to the node as
  it is read, and to the key once its values are open (`readBundle`).
- **Before anything is written** (`packages/server/src/bundle-media-files.ts`,
  `planMedia`): each carried file against the store. New, the same bytes, replaced (the
  same item names it here, read at the database's schema state), or refused. A refusal
  stops the install and names the files; the dry run reports both lists and is not clean.
- **Kept and undone:** what will be replaced is copied to `<run>/media/<key>` first;
  `undoStage` removes what was new and puts the replaced files back. `revertSections`
  restores them and returns their keys, which `site revert` prints.
- **Shown:** `REPLACED media/<key>` in the dry run and the apply, locally and over the
  remote protocol (`mediaReplaced`).
- **Tests:** `tests/site-file.test.ts` (the same bytes not counted; the item's own file
  replaced, listed and reverted; another's file refused and untouched; an import refused
  in its transaction leaving the file as it was) and `tests/content-bundle.test.ts` (the
  load check, sealed and open).
- **Docs:** `content-transfer.md` (Media), release notes with an upgrade note, the scan
  report.

## Not as planned

- **A revert whose run folder is gone does not list the files it could not put back.**
  Nothing records them outside that folder, and recording them would take a migration.
  It restores what the folder holds and says which.
- **Reverting a revert does not replace the files again.**
- Every carried file is still written, the identical ones too, so the count an import
  reports is unchanged.
