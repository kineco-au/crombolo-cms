# 1215 — A parent’s order is recorded whole, however many it holds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody with a very large folder, I want its order recorded whole when a workspace is published, so that an undo or another site doesn’t get the first ten thousand and guess the rest.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

The order of what is below a parent is read with a limit of 10,000 in three places in `packages/server/src/workspace-merge-run.ts` (near 1563, and 2264 to 2265) and without one in a fourth (near 2488). Below a parent with more children, what a publish records of the order before and after is cut short, and the places disagree.

## Plan

1. A test with a parent of 10,001 children, made below the operations so that it is quick: a publish that puts them in order records all of them, and its undo puts all of them back.
2. One reader of a parent's order, used by the four, with no limit or with pages of it.
3. What it costs at 50,000 is measured, for `951`.

No operation is added.

## Acceptance criteria

- [ ] A publish that orders a parent of more than 10,000 children records the whole order, and its undo restores it, on SQLite and Postgres.
- [ ] The order is read by one function in every place.
- [ ] The time and memory at 50,000 children are written here.
