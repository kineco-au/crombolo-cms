# 701 — A page deleted while search indexes it never deadlocks

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** next
**Depends on:** —

## Story

As someone deleting pages on a Postgres site, I want the delete to go through whatever the search
indexer is doing, so that a permanent delete or a discarded workspace never fails with an error
while search catches up in the background.

## Context

CI on the v0.106.0 release commit (`1656c58fe`, Postgres shard 1) failed once in
`tests/page-comments.test.ts`, "go with a workspace discarded, and with a page deleted for good",
with `deadlock detected` (40P01) "while deleting tuple in relation search_index_queue". The
shard passed on a rerun.

Two transactions took the same two rows in opposite orders:

- **A delete** (`deleteNodeRows`, a workspace's discard, emptying the recycle bin) deletes `node`
  rows first, holding them, and only at the statement's end does the `ON DELETE CASCADE` remove
  their `search_index_queue` rows.
- **The indexer** (`SearchIndex.#indexSome`, `packages/data/src/search.ts`) claims an item by
  locking its queue row (`FOR UPDATE SKIP LOCKED`), then writes the item's index entries. Those
  reference `node` (`search_index.node_id REFERENCES node`), so the insert takes a key-share lock
  on the `node` row the delete already holds.

The indexer waits on the delete for the node, and the delete waits on the indexer for the queue
row. Postgres kills one of them, and when that is the delete, the person's delete fails. SQLite
has a single writer and cannot deadlock this way.

## Decision

The indexer takes the rows in the order a delete does: the item's `node` row first, with
`FOR KEY SHARE SKIP LOCKED`, and only then its queue row. When a delete holds the node, the
indexer passes the item over, as it already does for a queue row another indexer holds. If the
delete commits, the cascade removes the queue row. If it rolls back, the item is still queued
and the next run indexes it. A key-share lock does not conflict with an ordinary save
(`FOR NO KEY UPDATE`), so saves never wait on the indexer.

## Acceptance criteria

- [x] The indexer locks an item's `node` row, skipping it when it is locked, before it claims the
      item's queue row.
- [ ] A Postgres test holds a page's `node` row as a delete does and runs the indexer: it finishes
      at once, the page left queued, and indexes the page once the hold is let go. It fails
      before the fix (the indexer waits on the node).
- [x] The test is listed in `docs/testing.md`, "One database only", with why.
- [x] The release notes carry it under `## Unreleased`.

## Implementation

- `SearchIndex.#indexSome` (`packages/data/src/search.ts`) selects the item's `node` row with
  `rowLock(tx, 'key share skip locked')` before it claims the queue row, and passes the item over
  when nothing comes back.
- `rowLock` (`packages/data/src/query.ts`) gains the `'key share skip locked'` mode. SQLite's
  select is left alone, as for the other modes.
- `tests/search.test.ts`, "passes over a page a delete holds, so the two never deadlock", runs on
  Postgres only. Postgres runs in CI alone, so it is still to run: the story closes once CI on
  `main` has run it.
- The SQLite suite: 7770 pass, 0 fail.
