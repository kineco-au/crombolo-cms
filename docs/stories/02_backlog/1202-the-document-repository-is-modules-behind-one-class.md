# 1202 — The document repository is modules behind one class

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1186, 1088

## Story

As a maintainer, I want `documents.ts` to be a class that calls modules, a group of methods at a time, so that a fault in schedules isn't looked for in 11,000 lines.

## Context

Item 14 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `packages/data/src/repositories/documents.ts` is 10,983 lines, and 24 of the stories since `938` name it. Its groups: shared reads and held writes (942-1260), a page in a workspace and its merge (1264-3110), reading and history (3113-4070), saving (4070-4640), publishing (4646-5130), rollback (5213-5850), bin and delete (5880-6390), move, copy, sort and restore (6396-6750), schedules (7045-7235), clearing old versions (7237-7555), names (7584-8020), types and properties (8108-8675), values (8678-9290), validation (9293-9470), event and language rows (9959-10738).

Separate repositories would be hard: the groups share the workspace, the transaction, the read-ahead and the held writes. Functions the class calls are the pattern already (`workspace-places.ts`, `binned-from.ts`, `served-before.ts`). The tree and bin groups are left to `1093`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. One object for what the groups share (the database, the workspace, `#read`, the held writes), passed to each module.
2. A commit each, in this order: schedules; clearing old versions; deleting a node's rows; storing values (8907-8970); validation; names; event and language rows; then reading and history, saving, publishing and rollback if the first seven went cleanly.
3. The class keeps every public method and hands on, so no caller changes.
4. In each module, what decides from its arguments alone is a function with a table.

**What may break.** The read-ahead batching: a module that reads past `#read` sends a statement for each page. Deleting a node's rows goes table by table in the order of the foreign keys, one statement a table, on purpose (story 246).

## Acceptance criteria

- [ ] Each group moved is a file that the class calls, and the class's public methods are the same: `bun run check` passes with no caller changed.
- [ ] `documents.ts` is under 6,000 lines, with the figures here.
- [ ] The statements sent for a read, a save and a publish are the same, held by the counts there are.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
