# 1250 — A page goes only where all below it is theirs to delete

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1223

## Story

As someone who runs a site where some pages are not every editor's to open or delete, I want deleting a page to ask about the pages below it as well, so that nobody deletes through its parent what they may not delete itself.

## Context

Found 2026-12-31, while `1144` was planned. Moving a page to the recycle bin, or deleting it, asked *Delete* of that page alone, and took every page below it along. *Empty* and a delete from the recycle bin asked whether the person may open the item at the top (`1223`) and nothing of what was in it. It has been so since the first release, 0.3.0.

**Decided by the maintainer, 2026-12-31:** the whole is refused with a count and no names; *Empty* leaves such a branch and counts it as staying.

## Implementation

- **What is asked** (`packages/content/src/rights-below.ts`): `lackedOf` answers which of the pages below aren't the person's, from their places and the person's rights, and is pure. Outside the recycle bin it asks *Delete*, as deleting the page itself does; in it, *Read* and *Delete*. In a workspace both the place Main has a page in and the workspace's own are asked, as for the page itself (`890`).
- **Where it is asked:** in the operations (`trashMany`, `delete`, `deleteFromBin`, `emptyBin`), so the back office, both APIs and `crombolo` have it, in Main and in a workspace; and in `mergeRefusals`, of whoever publishes a workspace that deletes a page, or undoes a change that made or restored one. A page the workspace has moved out of the branch isn't in it, and one deleted there by itself is asked by itself.
- **The words** are those of copying a branch (`990`): "You may not delete 2 pages below it, so nothing was deleted." Chosen among others, each page in the way has its own reason. Publishing says "You may not delete 2 pages below "News"."
- **The recycle bin:** `deletableInBin` is what *Empty* takes and what `recycle-bin empty` plans; the rest is under `hidden`. The list has `held`, how many of those shown *Empty* leaves, so that its question counts only what goes: "3 you can’t open or delete · Stay". *Empty* isn't there where nothing would go.
- **Read once a branch:** in Main, 6 statements on SQLite for a page with 2 or with 1,002 pages below it, and on Postgres too no more for the many than for the two. A workspace reads the pages' places in Main as well; that wasn't counted. The recycle bin's pages are read in one statement whatever is in it. Somebody who starts at the top and whose groups have no permission on any one page needs none of it, and nothing is read.

Not changed: a page somebody may delete but not open still goes with the one above it, as they may delete it by itself. Restoring a branch asks nothing of what is in it. An administrator's undo brings all of it back, as before.

## Acceptance criteria

- [x] Moving a page to the recycle bin and deleting it are refused with a count where one below isn't theirs, in Main and in a workspace, from the back office's API and the remote protocol that `crombolo` uses: `tests/rights-below.test.ts`, failing first.
- [x] So is publishing a workspace that deletes such a page, and undoing a restore that would put one back in the recycle bin: the same file. These two were written with the check in place and then seen failing with it taken out: both were answered 200, and the page went.
- [x] *Empty*, a delete from the recycle bin and `recycle-bin empty` leave a branch with a page they may not open or not delete, and count it: the same file, failing first, and `tests/recycle-bin-list-model.test.ts`.
- [x] An administrator's undo brings such pages back: the same file. It worked before as well, and the test keeps it so.
- [x] What is refused is a pure function with a table of cases, and a branch of 1,000 is read as one of 2: the same file.
- [x] No new `crombolo` command. No operation is added, and the pairs of `938` are made by an administrator, who may delete everything, so none ends differently.
- [x] `docs/permissions.md`, `docs/workspaces.md`, `docs/operations.md`, and the release notes under `### Security`.
