# 1190 — A type is built from its file apart from being saved

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the sync of type files to decide what each type becomes before it writes anything, so that renames, retirements and revivals are tried as a table.

## Context

Item 4 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and the best of the large ones. The transaction in `syncOnce` (`packages/schema/src/sync.ts:320`) is 788 lines, 615 its own; the proposal had 249.

- **Skip, refuse or apply** (321-418), from the version, the hash and what is prepared.
- **Data types** (517-648), with which key each gets.
- **Each type** (770-985): `resolveProperty` (795), `containerKeyFor` (884), and what was revived, deferred, renamed and retired. It changes `report` and shares `wasOn` as it goes.
- "Shipped types are never retired" is written twice in `sync.ts`, and the set is made once more in `check.ts`.

**What it reads:** the state of the schema, what is prepared, each type and data type as it is, what is retired, and who uses a data type. **What it writes:** the hash, folders, data types, types, retirements, value conversions, the state. **What it decides:** the step, each key, each type.

**One thing this doc had wrong.** It said that nothing is written while a type is built. `folderKey` (432) calls `ensurePath`, which makes a folder that isn't there. So the caller asks for the folder's key before the type is built, for that type and in today's order.

`1183` classes a type's change and does not cover this. It waits for this one, and so does `1231`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** `1229`, being built now, changes `sync.ts`. Step 1 reads it again after that; the rest is firm.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `sync.ts` again** once `1229` is in.
2. **Hold what there is.** A test in `tests/schema-sync.test.ts` keeps the report and the count of statements of a sync of 200 types: nothing changed, one renamed, one retired, one revived.
3. **`syncStep(facts)`**, in `sync-decisions.ts`. In: the files' version and hash, the current state, the prepared one, `production`, `cutOver`, `takeFiles`, `startsOnOlder`. Out: `{does: 'skip', why, bringInStep}`, `{does: 'rehash'}`, `{does: 'refuse', why}` or `{does: 'apply', prepared}`. `startsOnOlder` costs a read, so a small `asksOlderFiles(facts)` says when it is needed. The writes stay in `syncOnce`.
4. **`dataTypeKeyDecision(facts)`**: the key by alias, by key, freed, or the shipped email one, given what the reads answered. The delete it leads to stays outside.
5. **`isShipped(key)`** in `builtin.ts`, for the three places.
6. **`builtType(input)`.** In: the type in the files, the type as it is, what is retired, the folder's key, the data types' keys, whether the sync is ahead of a cut-over. Out: the type to save and a fragment of the report (created or updated, assigned, revived, deferred, renamed, retired), with what `wasOn` holds today. The caller joins the fragments in order. The check that two kinds don't claim one key stays with the caller.
7. **`syncOnce`** as step, data types, each type, save, retire, convert, tell. The transaction keeps the order.

**Tables of cases.** `syncStep`: version older, same and newer; hash same and not; prepared the same, older and none; in production and not; taking the files. `builtType`: new; unchanged; a field added, renamed, retired, revived, moved to another type with its key, given another editor; a group renamed; a folder; each as prepared and as current. `dataTypeKeyDecision`: each way to a key.

**Risk.** Low for `builtType`. A sync beside a running server, and one ahead of a cut-over, must take the same steps in the same order: `prepared-renames.test.ts` and `definitions-on-every-server.test.ts` pass unchanged.

**Pinned today by** `schema-sync.test.ts`, `schema-boot.test.ts`, `definition-order.test.ts`, `prepared-renames.test.ts`, `field-given-another-editor.test.ts`, `field-made-again.test.ts`, `field-moved-in-files.test.ts`, `type-made-again.test.ts`, `types-gone.test.ts` and `type-layout-published.test.ts`.

## Acceptance criteria

- [ ] `syncStep`, `dataTypeKeyDecision` and `builtType` are tried by a table with no database, covering a rename, a retirement, a revival, a move and a deferral.
- [ ] `builtType` changes none of its arguments.
- [ ] `syncOnce` writes in the order it did, and the report it returns is the same for the sites of `tests/schema-sync.test.ts`.
- [ ] The statements a sync sends are no more than before, held by a count at 200 types on both databases.
- [ ] `crombolo types sync` and `types check` answer as before.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
