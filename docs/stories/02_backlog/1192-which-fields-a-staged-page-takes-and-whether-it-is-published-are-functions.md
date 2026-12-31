# 1192 — Which fields a staged page takes, and whether it is published, are functions

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the decisions inside staging a change to be functions of what was read, so that the file with the most faults has its rules tried alone.

## Context

Item 6 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). 35 of the stories since `938` name `packages/server/src/change-transfer.ts`. Its weight is in `stageSite` (5053, 859 lines), `stageInto` (2552, 603) and `stagePage` (3697, 341), and every test builds whole sites (`change-transfer.test.ts`, 5,570 lines).

Read as pure, or pure once one thing is asked outside: which fields are taken, kept or in conflict (`stagePage` 3867-3933); published, brought back or in conflict (3995-4027); `stageOrder` (4203); `namesMet` (4466); the record kept and the notes of `stageInto` (3014-3063, 3087-3132) and its outright refusals (2599-2655); `siteDifference` in `stageSite` (5535-5612), free of reads already but a closure. The refusal's shape is written nine times.

A fault read here, for its own story: whether a page is still used looks for its key without dashes in short values of other workspaces and not of Main (4360-4406).

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `fieldsToTake(before, after, now, others, live, …)` returns taken, differing and kept; the caller asks `excused` only where something differs, as its answer is remembered for each item already.
2. `stagedStanding(…)`: published, brought back or in conflict, given what is live.
3. `stagedEntry`, `stagingNotes`, `refusedOutright` and one `refusedAs(…)` for the shape.
4. `siteDifference(base, after, options)`, `foldersNeeded`, `leftAsHereNotes`, `whichWorkspace`.
5. The loops of `stageInto` and `stagePage`, and the rest of `stageSite`, are left for `1095` and `1185`.

**What may break.** `stagingJob` (3386) holds the state that changes: orders, childless, binned, the read-ahead. Nothing lifted may keep any of it. Refusals before the workspace opens leave nothing, and those after must undo.

## Acceptance criteria

- [ ] Each function named is at the top of a file, with a table and no site.
- [ ] `wholly` still builds the factory again on the transaction, and a refusal after the workspace opens still calls `undo`: `tests/staging-refused.test.ts` passes unchanged.
- [ ] The statements a staging sends are no more than before, held by the count of `1101`.
- [ ] A random run of twenty minutes with the second site, on each database, finds nothing.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
