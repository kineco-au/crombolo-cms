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

- [x] A workspace with a loss whose title is over 255 characters is approved on Postgres and on SQLite, and the mark holds the title cut.
- [x] A mark is written by one function.
- [x] `docs/testing.md` lists the test if it runs on one database only, with why.

## Implementation

**What the test showed before the change:** a page whose name is 255 characters long, deleted in a workspace, is a loss titled "<name> deleted". Approving it on Postgres answered `value too long for type character varying(255)`, and nothing was approved. SQLite approved it, and its mark held the whole title.

- `WorkspaceMarkRepository.set` (`packages/data/src/repositories/workspace-marks.ts`) is the one function that writes a mark, for losses and items alike, and now cuts the name to the column. The cut one caller made is gone.
- **The other names:** an item's own mark goes through the same function. A rejection's thread keeps its name in `page_comment_thread`, whose writer cuts it already.

No operation and no migration.

**Tests:** `tests/workspace-mark-names.test.ts`, on SQLite and Postgres, so `docs/testing.md` has nothing to list.
