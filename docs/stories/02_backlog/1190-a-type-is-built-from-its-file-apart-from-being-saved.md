# 1190 — A type is built from its file apart from being saved

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the sync of type files to decide what each type becomes before it writes anything, so that renames, retirements and revivals are tried as a table.

## Context

Item 4 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and the best of the large ones. `syncOnce` (`packages/schema/src/sync.ts:313`) is 249 own lines with 70 branches. Lines 322-380 decide skip, refuse or apply from the version and the hash. Lines 740-985 build each type with its keys and what was revived, deferred, renamed and retired; the only await is `folderKey`, which can be read first, and nothing is written there today. `dataTypeKeyDecision` is 507-545. "Shipped types are never retired" is written twice (1014, 1032).

`1183` classes a type's change and does not cover this.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `syncStep(files, current, prepared, options)`: skip, refuse or apply. The writes of a new hash stay outside.
2. `builtType(type, existing, retired, keys, status)` returns the type and a fragment of the report, in place of changing `report` and sharing `wasOn`.
3. `dataTypeKeyDecision`, and one `isShipped(key)`.
4. `syncOnce` as `syncStep → save data types → builtType for each → save all → retire → convert → tell`.
5. A table of types against prepared or current, and renamed, retired, revived or moved.

**What may break.** Low for `builtType`. A sync beside a running server, and one prepared ahead of a cut-over, take the same steps in the same order: both are tried.

## Acceptance criteria

- [ ] `syncStep` and `builtType` are tried by a table with no database, covering a rename, a retirement, a revival, a move and a deferral.
- [ ] `syncOnce` writes in the order it did, and the report it returns is the same for the sites of `tests/schema-sync.test.ts`.
- [ ] The statements a sync sends are no more than before, held by a count at 200 types.
- [ ] `crombolo types sync` and `types check` answer as before.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
