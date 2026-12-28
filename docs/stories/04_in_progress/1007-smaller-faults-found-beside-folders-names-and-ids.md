# 1007 — Smaller faults found beside folders’ names and ids

**Epic:** T — Types and templates · **Priority:** could · **Size:** S · **Release:** 0.117.0
**Depends on:** 1004

## Story

As someone who makes and renames types, I want each of these refused or done right, so that none ends as a server error or comes undone.

## Context

Found by reading while `988` and `1004` were built, 2026-12-28. Not yet reproduced, but for the last, whose working half was tried on macOS.

- **A data type with an id in use:** `POST /data-type` with an id another item holds throws and isn’t refused (`packages/data/src/repositories/data-types.ts`).
- **`crombolo upgrade` and apostrophes:** the import patterns in `packages/cli/src/support/upgrade-*.ts` miss a path with an apostrophe in it, so that import isn’t rewritten.
- **A folder renamed only by case through the Management API, on macOS:** the old case stays on disk, so a later sync may put the old name back. Done in the tree, it holds.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] An id in use is refused with why, for every kind of definition and item that can be made with an id.
- [x] `crombolo upgrade` rewrites imports in folders whose names have an apostrophe.
- [x] A folder renamed only by case keeps its new name, on a disk that takes case for nothing too.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

On SQLite, before any fix:

- **An id in use, in Main:** pages, media, Library items, folders of every kind, members, member groups, packages and users answered with a server error. A blueprint was refused with the
  database's own words. A type or data type with another kind's id was a server error, and with the id of one of its own kind, a built-in one too, **was saved over it**, answered 201.
  A user group was told its alias was taken.
- **In a workspace:** a page with an id Main has was made, a second one. Types mostly were too. A dictionary item was told its name was taken.
- **Taken in Main since by another kind:** publishing the workspace's page was refused, but for its name, never its id.
- **Apostrophes:** none of five kinds of import was followed.
- **Case:** the folder stayed *Shop* on disk after being renamed *shop*.

## Implementation

- **One check beside the insert** (`packages/data/src/id-in-use.ts`). `refusingIdInUse` turns what the database says of a taken id into `IdInUse` (`packages/core/src/id-in-use.ts`), for
  nodes, packages and users. `refuseIdInUse` asks first where no insert would fail: a new type or data type, whose save writes over what is there, and anything made in a workspace.
  The router answers `IdInUse` once, with 400. User groups, webhooks and dictionary items in a workspace keep their 409, with the id named as why.
- **A publish** names an item whose id another kind has in Main, as something that stands in its way. For a type it is refused by the sync, which a start-up sync now reports and doesn't
  stop on.
- **What holds an id,** the recycle bin, deleted types and other workspaces included, is in `docs/permissions.md`, "An id in use". The words are the same for everybody.
- **`crombolo upgrade`** reads a path up to the quote it began with, and writes it back in quotes it can stand in. The folder an old definition names is read so too.
- **A folder's case:** after the files are written, each definition's folder is given its name as the database has it (`nameAsAsked`, `packages/server/src/definition-folders.ts`). It goes by
  another name in between, as a folder shared into a container from macOS does nothing when asked in one step. The tree's own rename does the same.
- No migration, no new command.

**Runs, 2026-12-29.** SQLite: 60 affected files, 1,007 pass and 1 fail, the review list in `tests/keys-per-workspace.test.ts`, which has the new query now and passes; then 15 more, 226 pass.
Postgres: the four test files of this story and `keys-per-workspace`, 51 pass. No full suite and no browser tests.
