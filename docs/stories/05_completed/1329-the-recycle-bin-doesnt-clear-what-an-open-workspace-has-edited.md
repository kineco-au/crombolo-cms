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
3. The bin's list tags it, as it tags one that is being restored: *Edited in a workspace* (approved by the maintainer, 2027-01-01). It names no workspace. The dialog of *Delete* says the same.

Otherwise *Delete*, *Empty* and their commands are as they were: what they name of this is `1088`'s.

**Before the mend** (SQLite, 2027-01-01): seven tests of `tests/bin-expires.test.ts` failed. A page, a media folder and a Library item that an open workspace had edited went on their day, and so did a page, a media folder and a Library folder that held one. The eighth failure was the tag, in `tests/recycle-bin-list-model.test.ts`.

## How it was built

- `worksOn` (`packages/data/src/repositories/workspaces.ts`) is one query: whether an open workspace has a copy of the item, or of anything below it, or moves one without deleting it there too. The list asks the same, so it says what the clearing does.
- An item that an open change restores is tagged *Being restored* only, as before.
- The sequences of `938` know what stays (`keptByWork`, `tests/support/operation-days.ts`), worked out apart from `worksOn`. While something stays on the first site, the second site's days don't pass: it has no such workspace.

## Acceptance criteria

- [x] A page, a media item and a Library item that an open workspace has edited stay in the recycle bin past their days, with the edits, and so does a page, a media folder or a Library folder that holds one. (`tests/bin-expires.test.ts`)
- [x] It goes at the next clearing once the workspace is published or discarded, or the change is undone there.
- [x] One that a workspace only deletes goes on its day.
- [x] The bin's list, the item's page and the dialog of *Delete* say so, and name no workspace.
- [x] No new `crombolo` command, as nobody starts the clearing. `crombolo recycle-bin list` gives `goesAt` as before, and doesn't say why something stays, as it doesn't for what a change restores.
- [x] No migration. Tested on SQLite and Postgres. `docs/changes.md`, `docs/operations.md`, `docs/workspaces.md` and the release notes say it. Row M32 of `docs/places.md` comes with `1087`, which brings that page.
