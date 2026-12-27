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

- [ ] Tests first, committed failing: a Library folder with items and folders below, binned, then restored and moved out, in Main and in a workspace, by the
      Management API, the back office's calls and `crombolo`. It and all below are out of the bin, unpublished as `919` has it, in their place and order, or
      at the top level where the parent is gone, as for pages. Items binned by themselves before the folder stay in the bin.
- [ ] An item inside a binned folder restored alone goes as a page below a binned page does.
- [ ] Folders that an earlier release moved out, with items still marked as binned, are put right (migration 179).
- [ ] Whoever may not open an item in it, the start folders, and what uses it, as pages have it. Media folders are checked to do all this already.
- [ ] A Library item or folder deleted by hand in Main is in the list of changes, as a page is, and can be undone.
- [ ] No new command unless one is missing for pages' equivalent. Tests on SQLite and Postgres, docs, and release notes.
