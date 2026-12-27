# 930 — A Library folder comes out of the recycle bin with what is in it (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 919

## Story

As an editor, I want a Library folder I take out of the recycle bin to come back with everything that was in it, so that I can undo deleting it.

## Context

Found while building `919`, and confirmed in the code, 2026-12-27.

- Restoring a Library folder (`PUT recycle-bin/element/folder/{id}/restore`) answers 404, "The element is not in the recycle bin."
- Moving one out (`PUT element/folder/{id}/move`) moves it, but it and its items stay marked as in the bin, so they are in no list.
- A Library item deleted by hand in Main isn't in the list of changes, though a page is, so there is no undo of it. Nor is a folder.

## Acceptance criteria

- [x] Tests first, committed failing: a Library folder with items and folders below, binned, then restored and moved out, in Main and in a workspace, by the
      Management API, the back office's calls and `crombolo`. It and all below are out of the bin, unpublished as `919` has it, in their place and order, or
      at the top level where the parent is gone, as for pages. Items binned by themselves before the folder stay in the bin.
- [x] An item inside a binned folder restored alone goes as a page below a binned page does.
- [x] Folders that an earlier release moved out, with items still marked as binned, are put right (migration 179).
- [x] Whoever may not open an item in it, the start folders, and what uses it, as pages have it. Media folders are checked to do all this already.
- [x] A Library item or folder deleted by hand in Main is in the list of changes, as a page is, and can be undone.
- [x] No new command unless one is missing for pages' equivalent. Tests on SQLite and Postgres, docs, and release notes.

## Implementation

`tests/library-folder-recycle-bin.test.ts` and `-cli.test.ts` failed 18 of 19 before the change. The one that passed is media folders, which did all this already.

- **In and out.** `FolderRepository.toRecycleBin` keeps where the folder was and since when (`node.original_parent_id`, `node.trashed_date`). `restore` puts it back there, or at the
  top level where that is gone, and refuses a place in the bin. A move out of the bin does the same. What was in the bin before the folder isn't below it, and stays.
- **The bin shows folders,** with what is in them. Emptying it deletes them: they were left in the database, unseen. Its address for deleting one item took one that wasn't in the bin, and
  no longer does. `item/element/folder` left out each folder's name, so the restore dialog waited for ever, for a folder and for an item that came from one.
- **Migration 179** (`AddFoldersInBin`) adds the two columns, and clears the marks of what an earlier release moved out of the bin. A folder binned before it has no place kept.
- **Deleted in Main, it is a change.** `ElementStore.standing` reads what goes before it goes: each item with what was live, each folder with its name and place
  (`library-folder-change.ts`). The undo makes folders again before what was in them. `docs/changes.md`, "A Library folder deleted".
- **The command line.** `recycle-bin list` and `restore` take `--library`, here and on a hosted site with the `library-recycle-bin` capability. The protocol gives the Library's bin only
  where `kind=library` is asked for, so an older command line isn't sent a kind it doesn't know.
- **In a workspace** the bin and the Library's folders are Main's, as before, so a folder is restored in Main. What a workspace holds of an item in it is kept, and publishes once it is out.
- **An import undone.** `crombolo site revert` left in the bin, unsaid, a page or folder it could not put back because what that was in is in the bin now. It is refused by name (`parent-in-bin`, a `person`
  finding), or left there with `skip`. A folder whose place is gone for good goes to the top level, as before. An import refuses rather than ignores the same answer.

**Left as it was.**

- A Library item deleted for good in Main comes back from an undo as a draft, as a page deleted so does. What was live is kept with the change (926's `asRemoved`), for the day it is used.
- `recycle-bin empty` deletes pages and media only.
- Media deleted by hand in Main is not recorded as a change.
- An item in a binned folder that a workspace moves out can't be published (*is no longer in Main*), as a page below a binned page can't.
