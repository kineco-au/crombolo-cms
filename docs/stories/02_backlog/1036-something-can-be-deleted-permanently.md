# 1036 — Something can be deleted permanently

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 943, 1097, 1122, 1148, 1152

## Story

As an administrator, I want an undone deletion to bring back everything, and a way to delete something permanently, so that a mistake costs nothing and a person’s details are gone when they have to be.

## Context

Asked for by the maintainer, 2026-12-29, as keeping what is deleted for good for 30 days. Most of that is there already: the undo of a deletion in *Changes* brings back pages and Library items with all below them (`931`), and `943` does the same for media, whose files it keeps for 30 days. So the maintainer made it about what is missing, the same day:

- **Nothing can be erased.** What a page or Library item held stays in the change that deleted it, with no time limit, so a person’s details can’t be removed at their request.
- **An undone deletion loses the item’s earlier versions and its scheduled times.**

It covers what a person deletes, not what a publish, an undo or an import does.

**Decided:** it is a choice as something is deleted for good. Where the item is deleted from the recycle bin, or the bin is emptied, the confirmation has a box, unticked: **Delete permanently**, and beneath it *This can’t be undone.* It is there for whoever may delete from the bin. The command’s flag is `--permanently`. `943` uses the same words for media.

Backups made before still hold what was deleted, which the guide says.

**Into 0.118.0 by the maintainer, 2026-12-30,** with the recycle bin as a list (`1150` to `1155`), so that *Delete permanently* means it from the start, beside an ordinary delete.

**To look at when it is planned:** what else holds the content, such as earlier changes of the same item, open workspaces, the search index, and sites the changes were carried to; and what somebody does who left the box unticked.

## Plan

**What is so today,** read in the code and not run

- `crombolo recycle-bin empty --media --permanently` (`943`) deletes media files at once, with those kept from before unless `--older-than` is given. The change still keeps the item’s names, values and versions, and its undo says *Not back, as its file was deleted for good*. It is a flag of `emptyBin`, `delete` and `deleteFromBin` in `media-operations.ts`. Pages and the Library have none, and no screen has the box.
- A version goes with its item. Changes name a page by its version (`event_id`), so an earlier change that only edited it holds none of its text once it is deleted for good. The change that deleted it does.
- Nothing checks a change’s kept texts against a hash or a signature, so one can be taken out. `tree_hash` is of the site’s files. A text (`file_blob`) goes once nothing names it (`collectTexts`), and one shared with another item stays for that item.

**What holds an item after it is deleted for good**

| Where | Done | What is left |
|---|---|---|
| Its versions, values, comments on it, rules, hostnames, search rows, and edits of it in workspaces | Gone already (`deleteNodeRows`) | A workspace that changed it is asked at its publish (`gone`), without its name |
| Changes, undos and reverts: `pages/<key>`, alone, `below` or `binned` | The text is taken out and the class is `erased` | The row: which item, its name, what was done, who, when. Undo and export leave it out and say so |
| The same changes: `imported/`, `access/`, `media-access/`, `schedules/` of its key | Deleted | `places/`, `orders/`, `siblings/`, which hold keys alone |
| What imports remember (`content_applied`, both states) | Deleted | An import that still has the item makes it new |
| `change_source.snapshot`, `change_source_staged.snapshot` | Its entry is taken out | As above, staged where somebody sees it |
| A workspace where an undo, or a change from another site, is making it again | Taken out of it | That workspace says so |
| Translation jobs (`units`, `returned`) | Emptied. A job still out is stopped for it | That there was a job |
| Files: in the media store, in `.deleted/`, and those only its versions named | Deleted at once | Nothing |
| Search outside the database, and other servers’ caches | Told, as for any deletion | Nothing, once they answer |
| Its name in the audit log, notices, e-mails waiting, reports and webhooks waiting | Stays, as decided below | Its name, who, when, and its key |

**Not reached, and named** before it is confirmed and in the guide: backups; other sites and site files the changes went to; what the site’s own folder or git holds; e-mails and webhooks sent; a CDN and logs; the free space of the database’s own files until it is written over. Form entries, visit figures, another item’s text that quotes it, and pages somebody made beneath it in a workspace are not what it held, and stay.

**What is done, in order**

1. **`eraseItems(tx, items)`** in `packages/data/src/repositories/erased.ts`: the table above, by key, whether or not the item is still there. In `ChangeRepository`, `erased(keys)` stands beside `#keptNoMore`, which does this for one change. It marks the change that binned an item even where it kept no text yet.
2. **The one function of `1152`** takes `permanently`. It deletes without giving the text to a change, and calls step 1 in the same transaction, a part at a time for a large bin. The media flag becomes this one.
3. **After the commit,** a kind of work in `1097`’s journal, `erased`, that bears being done twice: the unnamed texts, the files, the searches outside, and a second look for what was being written meanwhile. **Its note holds keys and hashes, never a text.**
4. **Undo, export and staging** read `erased`: *Not back, as it was deleted permanently*. Where nothing else would come back, the undo is refused with that sentence.
5. **The routes, the protocol and the commands,** then the box, on `1154`’s board and screens.

**Settled here**

- The box, the right and the flag are of the deletion for good. `crombolo content delete --permanently` on what is in the bin deletes it at once. On what is still in the tree it makes and publishes the change that deletes it (`1148`), then erases it. Where that change waits for approval, nothing is erased, and it says to run it again afterwards. It is refused with `--workspace`.
- No scheduled time is left to bring back: a page has none from this release (`1122`), and a change recorded before kept only that there had been one (`kept-limits.ts`).
- What goes by itself (`1152`) is never erased.
- **No migration:** `class` is there already, and a server of 0.117.0 reads an item with no text as one not kept.

**Decided by the maintainer, 2026-12-30:** whoever may delete an item from the recycle bin may delete it permanently, and whoever may empty it may do that permanently, with the rights those ask today. There is no right of its own, so nobody who uses `943`’s flag today loses it. The box is unticked, and the confirmation says that it can’t be undone, by anyone.

**Decided by the maintainer, 2026-12-30:** its name stays, in *Changes*, the audit log, notices and what is waiting to be sent. What it held goes. The confirmation says so before anything is deleted: *Its name stays in Changes and the audit log.* Where a change has the name only inside the text that is taken out, step 1 keeps the name, and its languages’ names, with the row. The guide says that a name with a person’s details in it isn’t removed by this.

**Decided by the maintainer, 2026-12-30:** something deleted with the box unticked, or that left the bin by itself (`1152`), can be deleted permanently afterwards. The change that deleted it offers *Delete permanently* on its page (`1149`), for the items picked from it, to whoever may delete from the bin. The rest of the change can still be undone. `crombolo content delete --permanently` takes the key of something deleted already. It is step 1 with no deletion before it.

**To be decided:** whether bringing back the earlier versions is a story of its own, after 0.118.0. Recommended: yes. `versionsKept` and `versionsBack` work for every kind, and only media uses them (`keptVersions`, `removed-below.ts`). But every change that deletes would grow by each version of each page, and an undo goes through a workspace, which can hold none of Main’s. What is restored from the bin keeps its versions.

**Tests,** the first failing first, on both databases: `tests/deleted-permanently.test.ts` and its `-cli` twin. An item with a word nobody else has in its text, and another in its name, goes through every row of the table, is deleted permanently, and `tablesHolding` (`tests/support/every-table.ts`) with the site’s folder and media store must not find the first, and *Changes* and the audit log must still have the second. That test, not the table, is what says nothing was missed. Then: a text shared with another item, a branch, a large bin, a stop at each step, two servers, the undo and export of every change that named it, a source staged again.

**What may break.** `950`’s round trips: an erased item is on the list of what doesn’t come back, by an undo or an export. A backup made before still has it, so a restore of one brings it back, and the guide says to delete it again. `1098`’s notes hold the site’s files, not items, and need nothing.

**Order and size.** Erasing is L, the versions M. After `1097`, `1148` and `1152`; before the screens of `1154`, and before `1155` and `950`.

## Acceptance criteria

- [ ] A test shows each gap first.
- [ ] A page, a Library item or a media item deleted permanently, alone or with the bin, leaves nothing of what it or what was below it held: no change, version, workspace or file has it, nor any table, shown by looking for a word of it in all of them. Its name stays, and the confirmation says so. What can’t be reached, such as another site or a backup, is named before it is confirmed.
- [ ] Every row of the plan’s first table is tried, with a text that another item shares, which that item keeps.
- [ ] *Changes* still says that something was deleted, by whom and when, and not what it held. Its undo says that it was deleted permanently, and brings back the rest of that change. An export of any change that named it goes through and says it is left out.
- [ ] Someone who may not delete from the bin isn’t offered the box and is refused, by the back office, the Management API, the command and the protocol alike.
- [ ] A server stopped partway leaves an item that is whole or one that the next server finishes erasing, on both databases. Nothing of it is in the journal or the log.
- [ ] Something deleted with the box unticked or that left the bin by itself, can be deleted permanently afterwards, from the change that deleted it and by its key on the command line. The other items of that change are still brought back by its undo.
- [ ] The undo of any other deletion brings back the earlier versions of each item. No item has a scheduled time to bring back (`1122`), which a test shows for a change recorded by 0.117.0.
- [ ] `crombolo content delete` and `crombolo recycle-bin empty` take `--permanently`, for pages, media and the Library, and ask first unless given `--yes`, here and with `--profile`. A site too old to erase refuses it, and says why.
- [ ] Both ways of deleting are in the pairs and sequences of `938`, and in the round trips of `950`.
- [ ] Tests on SQLite and Postgres, the docs, the guide and release notes, and `bun run generate`.
