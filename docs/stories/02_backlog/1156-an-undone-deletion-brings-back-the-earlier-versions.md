# 1156 — An undone deletion brings back the earlier versions

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 943, 1119, 1122, 1152

## Story

As an editor, I want an item that was deleted for good to come back with its History when the deletion is undone, so that a mistake costs nothing.

## Context

Asked for by the maintainer, 2026-12-29, as part of `1036`: an undone deletion loses the item’s earlier versions and its scheduled times. **Decided by the maintainer, 2026-12-30:** it stays in 0.118.0. It is a story of its own so that it can be built and tested by itself.

What is restored from the recycle bin keeps its versions, as its rows never went (`1151`). This is about what has left the bin: deleted from it, gone when it was emptied, or gone by itself after its days (`1152`).

## Plan

**What is so today,** read in the code and not run

- **Media** has it, in Main alone. `keptVersions` (`removed-below.ts`) asks `versionsKept` (`documents.ts`), which reads each version whole with `atVersion`, one at a time. They are kept inside the item’s `pages/<key>` text. The undo makes the item and `versionsBack` saves it once for each version, then sets whose each was and when. They come back with new ids.
- **Pages and Library items** keep none: `keptVersions` answers an empty list for them.
- **An undo in a workspace** leaves media’s out too: *Back without its earlier versions, as a workspace holds none* (`change-undo-below.ts`). After `1119` every undo is in a workspace or a change with no workspace, so **media would lose what it has today** without this story.
- Changes (`content_transfer_change`, `change_published_before`) and approvals name a version by its id. An id is never given twice on either database (`identity`, `dialect.ts`), so once its item is deleted for good the id is free, and nothing else can have it.
- A version’s rows hold only what was changed in it. A field that stayed the same has no row.

**What is done, in order**

1. **Kept as rows.** `keptRows(db, nodeIds)`, in a new `packages/data/src/repositories/kept-versions.ts`, reads Main’s rows of the items, a chunk of items at a time, just before `deleteNodeRows` takes them: `content_version` with `document_version`, the names (`content_version_culture_variation`, `content_version_language`), `property_value`, and the records of versions cleaned up (`content_version_record`, with its changes). Languages are kept by their code, people by their key, a field by its id and its alias. Called where `keptVersions` is, for all three kinds, and for what `1152` puts in a change of its own.
2. **An item of its own in the change:** `pages/<key>/versions`, class `versions`, its text under `after`. `itemsOf` leaves it out unless it is asked for, so no list, preview or page of a change reads it. A server of 0.117.0 passes over a `pages/` item with nothing under `before`.
3. **Put back as Main’s, by the publish.** `undoInWorkspace` already notes the undone change with the workspace (`undo:<change id>`, `change_source_staged`). It always does so now, with the keys it makes again. In `apply` (`workspace-merge-run.ts`), straight after `adoptWorkspacePages` has made such a page Main’s and before it is saved, `rowsBack` writes the kept rows **under the ids they had,** none of them live and the last as the draft. The save and publish that follow add their version on top, as on any page. The workspace holds nothing of them.
4. **What an id gives back.** Changes made to the item before it was deleted name versions that are there again, so they can be compared, exported and undone again, which `docs/changes.md` says they can’t be. Version cleanup leaves the same ones as before.
5. **What isn’t there any more:** a value whose field was cleared away, or whose language was deleted, is left out. A retired field’s goes back to it, hidden, as on any page. A person who has gone is nobody. Blocks are inside a value and need nothing. An item whose type is gone can’t be made, as today.
6. **If an id is taken,** which only a database put together by hand has, all of that item’s versions get new ones in their order, as media’s do today.
7. **Media** goes the same way, with the files its versions name (`filesBack`), kept as `943` keeps them. A change recorded by 0.117.0 is read as it is now, through `versionsBack`, at the same place in the publish.
8. **What is said.** The sentence above stays only for a page or Library item deleted before the upgrade: *Back without its earlier versions, as they weren’t kept before 0.118.0*.

**What it costs,** reckoned from the 1.2 KB a page measured in `docs/changes.md`, and to be measured when it is built. One row in `change_item` and one text for each item, whatever the number of versions.

| | As rows | Each version whole, as media today |
|---|---|---|
| A page of ten fields of 500 letters, 50 versions, one field changed in each | about 45 KB | about 300 KB |
| 200 of them | about 9 MB, 10,000 versions | about 60 MB |

Two versions with a text the same share it only where nothing changed between them. A page that is one large block list is written whole each time, so there the two columns are nearly equal. It is no more than the versions took in Main before: the deletion moves them. But a change is never cleared away, so they stay until somebody deletes the item permanently (`1036`).

**Settled here**

- **Cleanup’s rules** aren’t applied to what is kept. What is there at the deletion is what they had left. They go on as before once it is back.
- **An export, and another site,** carry none, as for any page: a version’s id and its author mean nothing there. `950` has it on its list.
- **Erasing** (`1036`) deletes `pages/<key>/versions` of each item, in every change that has one.
- **No scheduled time comes back.** A page has none from this release (`1122`), and a change recorded before kept only that there had been one (`kept-limits.ts`).
- **No migration.** Nothing to draw, and no new command: `crombolo revert` undoes the change.

**Decided by the maintainer, 2026-12-30:** the comments on it come back too. They are lost the same way today: `deleteNodeRows` deletes the threads of published workspaces, which stay with the item, closed. They are two more tables in steps 1 and 3 and one more thing for `1036` to erase. Nobody is told of them again, and those of a workspace still open stay out.

**Tests,** the first failing first, on both databases: `tests/versions-come-back.test.ts` and its `-cli` twin, which compare the item’s History, each version as it reads, and each earlier change, before and after. For pages, Library items and media: deleted from the bin, emptied, gone by itself, with a branch below. Then: two languages, one deleted since; a field renamed, retired, cleared away, or of another kind since; a person gone; a version cleaned up; edited in the workspace before it is published; deleted and undone twice; a change undone that is older than the deletion; a deletion recorded by 0.117.0; the time and size for 200 pages of 50 versions.

**What may break**

- A field whose data was converted after the deletion: the kept rows have the older form, with the schema they were written under. The test for another kind of field says whether reading them converts it, before the rest is built.
- A 0.117.0 server beside this one that undoes a deletion made here brings back no versions, media’s included, and doesn’t say so. The release notes do.
- Writing 10,000 versions back is inside the publish, under its lock.

**Order and size.** M. After `1119`, whose undo it follows, and `1152`; before `1036` if it can be, and before `950` and the clear runs of `1100`.

## Acceptance criteria

- [ ] A test shows the gap first, for a page, a Library item and a media item, each undone as `1119` does it.
- [ ] A page, a Library item or a media item deleted from the recycle bin, gone when it was emptied, or gone by itself after its days, comes back by the undo of the change that deleted it with every version it had: its text, names and languages, whose it was, when, and whether it is kept from cleanup. So does each one that was below it.
- [ ] So do the closed comments on it and on each one below it, with whose each was and when, and nobody is told of them again.
- [ ] They are there once the undo is published, whether it was in a workspace or a change with no workspace, and also where the item was edited in it first. Discarding it leaves nothing behind, and the deletion can be undone again.
- [ ] A change made to the item before it was deleted shows, exports and can be undone as it could before the deletion.
- [ ] What can’t come back, as its field or its language is gone, is left out without stopping the rest. A deletion recorded before 0.118.0 says that the versions weren’t kept.
- [ ] No item has a scheduled time to bring back (`1122`), which a test shows for a change recorded by 0.117.0.
- [ ] An item deleted permanently (`1036`) leaves none of its versions or comments in any change. An export of the change that deleted it holds none.
- [ ] What 200 pages of 50 versions add to a change, and the time to delete them and to publish the undo, are measured on both databases and in `docs/changes.md`. Opening that change in *Changes* reads none of it.
- [ ] No new `crombolo` command: `crombolo revert` does it, here and with `--profile`.
- [ ] No operation added. The pairs and sequences of `938` compare an item’s versions after a deletion from the bin is undone.
- [ ] Tested on SQLite and Postgres. `docs/changes.md` says it, and no longer that such a page has lost its versions. The guide, release notes, and `bun run generate`.
