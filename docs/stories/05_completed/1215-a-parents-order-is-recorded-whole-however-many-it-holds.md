# 1215 — A parent’s order is recorded whole, however many it holds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody with a very large folder, I want its order recorded whole when a workspace is published, so that an undo or another site doesn’t get the first ten thousand and guess the rest.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

The order of what is below a parent is read with a limit of 10,000 in three places in `packages/content/src/workspace-merge-run.ts` and without one in a fourth. Below a parent with more children, what a publish records of the order before and after is cut short, and the places disagree.

## Plan

1. A test with a parent of 10,001 children, made below the operations so that it is quick: a publish that puts them in order records all of them, and its undo puts all of them back.
2. One reader of a parent's order, used by the four, with no limit or with pages of it.
3. What it costs at 50,000 is measured, for `951`.

No operation is added.

## Acceptance criteria

- [x] A publish that orders a parent of more than 10,000 children records the whole order, and its undo restores it, on SQLite and Postgres.
- [x] The order is read by one function in every place.
- [x] The time and memory at 50,000 children are written here.

## Implementation

- **Shown first.** `tests/order-kept-whole.test.ts` makes a media folder of 10,001 items in SQL, puts them in the opposite order in a workspace and publishes it. The change then recorded 10,000 of them.
- **One reader.** `DocumentRepository.everyChild` gives the rows below a parent in order, and `childOrder` their keys, however many. The three capped places and the uncapped one of the publish use them, and so does every other place that reads an order to record it or put it back: saves in Main (`content-events.ts`, `operations.ts`), an undo (`change-undo.ts`), a change taken from another site (`change-transfer.ts`), and an import and its undo (`packages/transfer`), which stopped at a million.
- **An undo compared the order with itself item by item,** so its time grew with the square of the number. It looks each up once now.
- **Not changed:** the list of children an extension is given (`site-content.ts`), and the pages below an extension's root (`extension-root.ts`), stop at 10,000. Neither is an order that is recorded.

### What it costs

Measured on 2026-12-31 in the test containers, once each. Memory is how far the process's rose during the step.

| Step | 10,001, SQLite | 10,001, Postgres | 50,000, SQLite | 50,000, Postgres |
|---|---|---|---|---|
| Put in order in a workspace | 0.6 s, 95 MB | 5.2 s, 102 MB | 2.8 s, 263 MB | 20.5 s, 116 MB |
| Published | 1.3 s, 121 MB | 5.5 s, 88 MB | 13.6 s, 405 MB | 30.5 s, 81 MB |
| Undone in a workspace | 9.6 s, 112 MB | 66.1 s, 12 MB | 41.9 s, 208 MB | 301.2 s, 105 MB |
| That undo published | 1.4 s, 70 MB | 4.4 s, none | 14.0 s, 75 MB | 29.6 s, 181 MB |

An undo costs some 6 ms an item on Postgres, which is for `951`. Straight in Main, before the comparison was mended, it took 19.5 s and 128 s at 10,001, and 110 s at 50,000 on SQLite.

`CROMBOLO_ORDER_ITEMS=50000` runs the test at another number. It adds about 13 s to the suite on SQLite and 82 s on Postgres.
