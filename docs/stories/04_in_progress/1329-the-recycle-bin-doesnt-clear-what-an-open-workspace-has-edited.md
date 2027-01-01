# 1329 — The recycle bin doesn't clear what an open workspace has edited

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1152

## Story

As someone who works on a page in a workspace, I want my edits to still be there when I come back, so that they don't go because somebody else put the page in the recycle bin a month ago.

## Context

Found 2027-01-01, while `1087` was written. When Main deletes an item for good, the edits that open workspaces have of it go with it (`deleteNodeRows`, `packages/data/src/repositories/documents.ts`): only a row with its name stays, so that the publish can say so. Shown on SQLite for a page, a media item and a Library item: one saved version in the workspace before, none after.

A person who deletes from the recycle bin decides that. Since `1152`, which is new in 0.118.0, the bin also clears itself after 30 days, and then nobody has.

`1088` (0.119.0) gives the whole answer: the publish asks, and the edits are kept until it does.

## What to build

1. The bin clearing itself passes over an item that an open workspace has edited or moved, and one that holds such an item below it. It goes at the next clearing once the workspace is published or discarded, or the change is undone in it. An item that the workspace only deletes goes.
2. It is the check that what an open change restores has already (`stillDue`, `packages/server/src/bin-expiry.ts`), asked under the same lock.
3. The bin's list tags it, as it tags one that is being restored: *Edited in a workspace* (provisional). It names no workspace. The dialog of *Delete* says the same.

Otherwise *Delete*, *Empty* and their commands are as they were: what they name of this is `1088`'s.

## Acceptance criteria

- [ ] A page, a media item and a Library item that an open workspace has edited stay in the recycle bin past their days, with the edits, and so does a page, a media folder or a Library folder that holds one. (`tests/bin-expires.test.ts`)
- [ ] It goes at the next clearing once the workspace is published or discarded, or the change is undone there.
- [ ] One that a workspace only deletes goes on its day.
- [ ] The bin's list, the item's page and the dialog of *Delete* say so, and name no workspace.
- [ ] No new `crombolo` command, as nobody starts the clearing. `crombolo recycle-bin list` gives `goesAt` as before, and doesn't say why something stays, as it doesn't for what a change restores.
- [ ] No migration. Tested on SQLite and Postgres. `docs/changes.md`, `docs/operations.md`, `docs/workspaces.md` and the release notes say it, and the row in `docs/places.md`.
