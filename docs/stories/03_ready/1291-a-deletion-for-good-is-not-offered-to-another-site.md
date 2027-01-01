# 1291 — A deletion for good is not offered to another site

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** 0.120.0
**Depends on:** —

## Story

As someone who brings another site's changes here, I want the ones that would do nothing here left out of the list, so that I am not asked to take them.

## Context

Deleting for good from the recycle bin, emptying the bin and the timed clean-up are each site's own: the other site has the item in its own bin and keeps it there (`430`). What was deleted is still kept in a change, so that it can be undone, and that change is of the kind `edit`, which `crombolo workspace pull --from` and `workspace open --from` list and take. Taking one makes a change with nothing in it.

Each still raises its `…Delete` or `…EmptiedRecycleBin` event. The timed clean-up also raises `ChangePublished` for the change that keeps what was in no other, and a site that goes to take that change is to be told there is nothing to bring.

## Plan

1. **Which changes:** of the kind `edit`, with no file, order or rule in it, where every row is a deletion of something that was in the bin: `isTrashed` in the item it keeps, or a Library folder's (`keepRemoved`, `keepRemovedFolder` in `content-events.ts`). A pure function, with a table of cases. A change from an earlier release that also edits something is offered as before.
2. **The list** another site reads says so of each, and `changesLacked` (`packages/cli/src/support/bring-changes.ts`) leaves them out. The site's own list of changes shows them as it does now. A site on an earlier release says nothing of it, and its are offered as before.
3. **`GET changes/{id}/bundle`** answers 409 that there is nothing to bring, beside the two refusals `exportChange` has.
4. **Nothing waits for one:** `exportChange` leaves them out of `depends`. The undo of such a deletion names it as the item's last change, so without this the undo couldn't be taken.
5. **Docs:** `docs/changes.md` says in one place that the three are each site's own, which events they raise, and the clean-up's change as the one exception. The release note has a line for hosts that take changes on `ChangePublished`.

**Commands.** None is added. **Operations.** None is added: deleting for good and emptying are in the pairs and sequences of `938`.

## Acceptance criteria

- [ ] A deletion for good, an emptied bin and the timed clean-up are not listed by `workspace pull --from` or `workspace open --from`, and are listed on their own site.
- [ ] Asked for by its id, one answers that there is nothing to bring.
- [ ] The undo of one, published there, is taken here.
- [ ] A change that also holds something else is taken as before.
- [ ] `docs/changes.md` and the release note say it.
