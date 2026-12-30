# 1036 — Something can be deleted permanently

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 943, 1152

## Story

As an administrator, I want an undone deletion to bring back everything, and a way to delete something permanently, so that a mistake costs nothing and a person’s details are gone when they have to be.

## Context

Asked for by the maintainer, 2026-12-29, as keeping what is deleted for good for 30 days. Most of that is there already: the undo of a deletion in *Changes* brings back pages and Library items with all below them (`931`), and `943` does the same for media, whose files it keeps for 30 days. So the maintainer made it about what is missing, the same day:

- **Nothing can be erased.** What a page or Library item held stays in the change that deleted it, with no time limit, so a person’s details can’t be removed at their request.
- **An undone deletion loses the item’s earlier versions and its scheduled times.**

It covers what a person deletes, not what a publish, an undo or an import does.

**Decided:** it is a choice as something is deleted for good. Where the item is deleted from the recycle bin, or the bin is emptied, the confirmation has a box, unticked: **Delete permanently**, and beneath it *This can’t be undone.* It is there only for those with the right. The command’s flag is `--permanently`. `943` uses the same words for media.

Backups made before still hold what was deleted, which the guide says.

**Into 0.118.0 by the maintainer, 2026-12-30,** with the recycle bin as a list (`1150` to `1155`), so that *Delete permanently* means it from the start, beside an ordinary delete.

**To look at when it is planned:** what else holds the content, such as earlier changes of the same item, open workspaces, the search index, and sites the changes were carried to; and what somebody does who left the box unticked.

## Acceptance criteria

- [ ] A test shows each gap first.
- [ ] A page, a Library item or a media item deleted permanently, alone or with the bin, leaves nothing of what it or what was below it held: no change, version, workspace or file has it. What can’t be reached, such as another site, is named.
- [ ] *Changes* still says that something was deleted, by whom and when, and not what it held. Its undo says that it was deleted permanently.
- [ ] Without the right, the box isn’t offered and the request is refused.
- [ ] The undo of any other deletion brings back the earlier versions, and the scheduled times still to come, of each item.
- [ ] `crombolo content delete` and `crombolo recycle-bin empty` take `--permanently`, and ask first unless given `--yes`, here and with `--profile`.
- [ ] Both ways of deleting are in the pairs and sequences of `938`.
- [ ] Tests on SQLite and Postgres, the docs, the guide and release notes.
