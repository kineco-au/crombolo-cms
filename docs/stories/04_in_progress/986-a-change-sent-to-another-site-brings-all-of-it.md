# 986 — A change sent to another site brings all of it

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who sends a change to another site, I want everything in it to arrive or be named, so that nothing is lost on the way.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A page taken out of the bin and edited in one change arrives with its old text, unsaid (`stagePage` in `packages/server/src/change-transfer.ts` returns once it has restored it). A send-back that joins the two loses it the same way.
- What is asked for *since* a change carries no deletions or moves and doesn’t say so (`exportSince`). A page made and then binned since arrives as a draft at the top level.
- A page restored from Main’s bin in an open workspace is left out of that workspace’s export, unsaid.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A page restored and edited arrives restored and edited.
- [x] Deletions, moves and restores since a change are carried.
- [x] What can’t be carried is named where the change is made and where it arrives.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/change-transfer.test.ts`, "a change sent to another site brings all of it", on SQLite and Postgres. The behaviour is in [changes](../../changes.md#between-sites).

What the tests showed, failing first: every fault held, a send-back that joins a restore and an edit too. Edits since a time also left out a new order, a page taken down and a time to publish or unpublish.

- **Restored and edited:** `stagePage` (`packages/server/src/change-transfer.ts`) goes on after it takes the page out of the bin, unless the change did nothing else to it.
- **An open workspace:** `exportWorkspace` carries a page it took out of Main's bin as `restored`.
- **Since a time:** `itemsChangedSince` (`packages/data/src/repositories/changed-since.ts`) reads where each item stood then: from the changes recorded since, and from the audit log for what they don't say, as whether an item was in the
  bin at that moment, where a change began before it. `exportSince` carries each, or names it in `leftOut`.
- **Who may take it** is asked of where each stood too (`closedSince`, `packages/server/src/changed-since-access.ts`), as it is for one change.
- **An earlier release:** `places` says a change since a time holds these. Without it, staging says that moves and deletions are not in it.
- **No migration.**

Choices:

- A media item or Library item moved elsewhere is named and not carried: Main keeps no record of where it stood, so the other site couldn't tell whether it had moved it too.
- An item made and deleted since isn't there at all, and one deleted that was in the bin already isn't either.
