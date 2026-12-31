# 1191 — A page’s merge is decided from what was read

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186, 1088

## Story

As a maintainer, I want what a workspace's page and Main's become, field by field, to be a function of the three versions, so that the rules for a page made in the workspace, one with a twin and an ordinary one are a table.

## Context

Item 5 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `#mergePage` (`packages/data/src/repositories/documents.ts:2287`) is 178 lines with 53 branches. It finds Main's twin, reads the base, the workspace's and Main's values, compares fields (2367-2397), names and template (2423-2440, 2522-2530), access (2442-2463) and languages, and applies earlier answers (2555-2580).

No test names `workspaceMergePages`, and `tests/workspace-merge-plan.test.ts` starts from its result, so the comparison is not tried without a database. `1088`, in 0.118.0, covers where an item is and not its fields: this follows it.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `readPageMerge(...)` gives one plain object: base, mine, theirs, languages, the twin, earlier answers. Reads stay behind `#read`, for the read-ahead.
2. `pageMergeOf(read)` gives the fields: `valueFields`, `nameFields`, `accessField`, `withKeptBases`.
3. The table: a field changed on one side, on both alike, on both differently, in one language, a page made in the workspace, one with a twin, one whose base is gone.

**What may break.** It relies on the read-ahead batching: a read moved out of `#read` would send a statement for each page. What `1175` later asks of clashes stands on this function, so its answer must not change.

## Acceptance criteria

- [ ] `pageMergeOf` is tried by a table with no database, and `tests/workspace-merge-plan.test.ts` can start from it.
- [ ] A publish reads no more than before, held by the count in `tests/open-workspaces-read.test.ts`.
- [ ] The clashes of `tests/workspace-merge.test.ts` and `workspace-merge-two.test.ts` are the same, word for word.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
