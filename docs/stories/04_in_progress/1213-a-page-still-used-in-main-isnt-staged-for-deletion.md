# 1213 — A page still used in Main isn’t staged for deletion

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who takes another site’s changes, I want a page that something in Main still uses to be kept, so that a deletion from the other site doesn’t leave pickers here pointing at nothing.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

`usersOf` in `packages/server/src/change-transfer.ts` (near 4360) looks for what still uses a page before a staged change deletes it. For other workspaces it looks for the page's key with dashes and without, in short values and in long ones. For Main it looks for the key with dashes in short values and both forms in long ones: the key without dashes in a short value isn't looked for. So a use in Main kept that way is missed, and the page is staged for deletion as if nothing used it.

## Plan

1. A test with two sites: a page used in Main by a value that holds its key without dashes, in a short value; the other site's change deletes the page; staging says it is still used, as it does for a workspace.
2. One search for both, given Main or a workspace, so the two can't differ again.
3. The same looked at for media and Library items, which have searches of their own.

No operation is added.

## Acceptance criteria

- [x] A page used in Main is found by its key in either form, in a short value and a long one, and the staging says what uses it.
- [x] The search is one function for Main and for a workspace, tried by a table.
- [x] Media and Library items are found the same way, or the doc says why they need not be.
- [x] The tests fail before the change, on SQLite and Postgres; the release notes have it.

## Implementation

**One search.** `valuesNaming(db, key)` (`packages/data/src/repositories/references.ts`) finds the values that name an item by its key: with dashes or without, in upper or lower case, in a short value or a long one. `usersOf` uses it for Main and for other workspaces, and so do the two searches of `ReferenceRepository`, which had the same conditions written out. Each adds only where it looks.

**What the test showed first** (`tests/change-transfer.test.ts`, "is found in use by its key in either form"). It tries four forms of the key, in a short field and a long one, in Main and in another workspace: 16 uses each for a page, a media item and a Library item.

| Database | Missed of 16, the same for each kind |
| --- | --- |
| SQLite | 2: the key without dashes, in a short value in Main |
| Postgres | 9: the same 2, and every other upper-case key, in Main and in a workspace |

Postgres tells upper case from lower in a search and SQLite doesn't, so the second fault was seen only there. It was in the search of workspaces too.

**Media and Library items** go through the same `usersOf`, so they had the same fault and have the same mend.

No operation is added, so there is no new command and no new pair of operations.
