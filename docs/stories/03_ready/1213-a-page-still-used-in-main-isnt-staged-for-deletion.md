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

- [ ] A page used in Main is found by its key in either form, in a short value and a long one, and the staging says what uses it.
- [ ] The search is one function for Main and for a workspace, tried by a table.
- [ ] Media and Library items are found the same way, or the doc says why they need not be.
- [ ] The tests fail before the change, on SQLite and Postgres; the release notes have it.
