# 1214 — A loss with a long title can be approved

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an approver, I want to approve a workspace whose losses have long titles, so that an approval doesn’t fail on the length of a name.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

A loss's mark is written in two places in `packages/server/src/workspace-requests.ts`: near 1673 with `itemName: loss.title` as it is, and near 1749 cut to 255 characters. The column is `varchar(255)`. On Postgres the first fails for a longer title, and the approval with it; SQLite takes it.

## Plan

1. A test on Postgres: a loss whose title is over 255 characters is approved.
2. One writer of a mark, which cuts the name to the column, used by both.
3. The other names written to that table are looked at for the same.

No operation is added.

## Acceptance criteria

- [ ] A workspace with a loss whose title is over 255 characters is approved on Postgres and on SQLite, and the mark holds the title cut.
- [ ] A mark is written by one function.
- [ ] `docs/testing.md` lists the test if it runs on one database only, with why.
