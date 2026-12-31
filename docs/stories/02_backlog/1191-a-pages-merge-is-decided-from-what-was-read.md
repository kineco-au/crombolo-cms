# 1191 — A page’s merge is decided from what was read

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186, 1088

## Story

As a maintainer, I want what a workspace's page and Main's become, field by field, to be a function of the three versions, so that the rules for a page made in the workspace, one with a twin and an ordinary one are a table.

## Context

Item 5 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `#mergePage` (`packages/data/src/repositories/documents.ts:2285`) is 345 lines, 230 its own.

**What it reads,** mostly behind `#read` or `#settled`, so that many pages are read together: Main's copy under the same key (the twin); the type's properties; the values as begun, in the workspace and in Main; names; who may see it; each language's row; which versions are the workspace's own; names from before; earlier answers; the document's row; the parent and the type's key.

**What it writes:** nothing.

**What it decides,** in this order, which is the order of the fields: which values are compared, and which of a retired field are left out; the name and the template; who may see it; a name for each language, and then the page's own name taken away where there are languages; what answers kept from before replace as the base; what a staged change found, as the base. Three rules run through it: a page made in the workspace has no base and no Main; one with a twin has an empty base; an ordinary one has all three.

It is called by `workspaceMergePages` (2242), which the publish, the changes sent to another site and the copy of an item all use. No test tries the comparison without a database: `tests/workspace-merge-plan.test.ts` starts from its result.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** `1088`, which covers where an item is and not its fields, and `1123`, which takes `sharedEdited` out of the answer: both in 0.118.0. Step 1 waits for them, and the rest is firm. It is best built straight after `1202` and not beside it: `1202` moves parts of `documents.ts` to files of their own and changes the calls inside `#mergePage`. `1175` stands on the function.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `#mergePage` again** once `1088`, `1123` and `1202` are in.
2. **Hold what there is.** A count of statements for a publish of 200 pages, with `tests/support/query-count.ts`, as `tests/large-change.test.ts` does. (`tests/open-workspaces-read.test.ts`, named here before, holds a list of functions and no count.)
3. **`page-merge.ts`** in `packages/data/src`, beside `kept-bases.ts`: the type `PageMergeRead`, one plain object with `standing` (`made`, `twin` or `ordinary`), the three sets of values, the three names, the rule in each, the languages, the kept answers and the staged bases.
4. **`pageMergeOf(read)`** gives the fields. It calls, in order, `valueFields`, `nameFields`, `accessField`, `languageFields` and `withKeptBases`, each exported and pure. `baseFor(standing, value)` holds the three rules in one place; today each field writes them out.
5. **`#mergePage`** reads, asks and answers. What is read only when needed stays so: names from before only where a language has none in the version it began from and Main has moved on, and what is pending only for a language that Main has.

**Table of cases.** For each of the three standings: a value changed on one side, on both alike, on both differently, in one language, in an environment; a retired field changed and not changed; the base gone; a page in languages and one without; who may see it touched and not touched; a kept answer; a staged base; a kept answer and a staged base on one field, where the staged one wins.

**Risk.** A read moved out of `#read` would send a statement for each page: step 2. The order of the fields is the order conflicts are listed in, so the table compares lists and not sets.

**Pinned today by** `workspace-merge.test.ts`, `workspace-merge-two.test.ts`, `workspace-merge-plan.test.ts`, `workspace-merge-api.test.ts`, `workspace-merged-pages.test.ts`, `workspace-copy.test.ts` and `change-transfer.test.ts`.

## Acceptance criteria

- [ ] `pageMergeOf` is tried by a table with no database, and `tests/workspace-merge-plan.test.ts` can start from it.
- [ ] A publish of 200 pages reads no more than before, held by a count on both databases, made before the first change.
- [ ] The clashes of `tests/workspace-merge.test.ts` and `workspace-merge-two.test.ts` are the same, word for word and in the same order.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
