# 935 — What left a binned branch in a workspace can be published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 930

## Story

As someone working in a workspace, I want an item I took out of something in the recycle bin to publish, so that my work on it isn't stuck.

## Context

Found while building 930, 2026-12-26.

1. A page, media or Library item in the recycle bin by itself can be moved or restored out of it in a workspace, and publishes. One inside a binned branch can be moved there too, but the publish is refused:
   *"Winter" is no longer in Main.*
2. The recycle bin's list is empty for someone limited to part of the site. `GetRecycleBin…Siblings`, which lists what is beside one item in it, doesn't ask, for documents and media.
3. A publish's summary links every deleted item to the content recycle bin, a media or Library item too.

## Acceptance criteria

- [x] A page, media or Library item two levels down in a binned branch, moved out of it in a workspace, publishes with what is below it.
- [x] The same with the branch restored in Main meanwhile is refused by name, and with the bin emptied is asked about by name. One moved in the workspace before Main binned the branch is still refused by name.
- [x] The publish can be undone.
- [x] Someone limited to a folder is told nothing of what is beside an item in any recycle bin.
- [x] The summary links each deleted item to its own recycle bin, and has no link where there is none or the person may not open it.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/workspace-out-of-a-binned-branch.test.ts` failed 17 of 23 before the change. Three of the failures were a restore made in a workspace, which is refused as it always was (*Not in a workspace*):
the recycle bin is Main's, and a workspace takes an item out by moving it. Those tests are gone.

1. **Out of a branch.** A move records where the item stood (`base_parent_id`). For one in the bin at any depth that is now the bin itself, as it was for one in it alone, so the publish knows it is
   taken out, and tells it from one Main put in the bin after the move.
2. **Main moved on.** The branch restored: *was moved in Main since*, as for one in the bin alone. Moved again in the workspace, it publishes. The bin emptied: `deleteNodeRows` leaves the
   `gone` marker for an item a workspace only moved, as it did for one it had changed. That holds for any item Main deletes for good, in the bin or not.
3. **Undone.** The undo took pages below the item for ones added since. What came out with it is kept with its place (`along`), for a move or restore made by hand in Main too. Undone, the item is
   in the bin by itself with what is below it, not in the branch it came from, as for one that was in the bin alone.
4. **Beside an item in the bin.** `GetRecycleBinDocumentSiblings` and `GetRecycleBinMediaSiblings` gave names to someone limited to a folder. They ask for the root as the lists do.
5. **The summary.** `binLink` (`workspace-client.js`). None for a blueprint, for what is not in the bin now, or for someone without the section or the root.

No migration. No new command: `crombolo workspace publish` and `changes revert` answer as the back office does.
