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

- [ ] A test shows each fault first, committed failing.
- [ ] An id in use is refused with why, for every kind of definition and item that can be made with an id.
- [ ] `crombolo upgrade` rewrites imports in folders whose names have an apostrophe.
- [ ] A folder renamed only by case keeps its new name, on a disk that takes case for nothing too.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
