# 1192 — Which fields a staged page takes, and whether it is published, are functions

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the decisions inside staging a change to be functions of what was read, so that the file with the most faults has its rules tried alone.

## Context

Item 6 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). 35 of the stories since `938` name `packages/server/src/change-transfer.ts` (6,343 lines). Its weight is in `stageSite` (5204, 612 own lines), `stageInto` (2646, 442) and `stagePage` (3826, 256), and nearly every test of it builds whole sites.

| Function | Reads | Decides | Writes |
|---|---|---|---|
| `stagePage` | the item in the workspace and in Main, its bin, its rule, what is live | which fields are taken, kept back or differ; whether it is published, brought back or in conflict | the page, its rule, its place, its state |
| `stageOrder` 4355 | the parent's items in order | whether they are in order already, clash, or the new order | the order |
| `namesMet` 4618 | the pages below each parent | which share a name, and with whom | nothing |
| `stageInto` | what is held, types, versions, files | the outright refusals; the record kept; the notes | the workspace, its files, its record |
| `stageSite` | the bundle, the site, what was staged before | the difference (`difference`, a closure that reads nothing), the folders needed, the notes, which workspace | through `stage` |

The shape of a refusal is written about nine times.

Whether a page is still used is `usersOf` (4485), and its fault is `1213`, in 0.118.0.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** This file is the one that 0.118.0 changes most: `1119`, `1123`, `1124`, `1078` to `1081`, `1213`, `1220`, `1221` and `1222` all go first. So step 1 is to read it again, and what each function is given waits for that. Firm: that these decisions can be lifted, and the order of the steps. `1095` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `change-transfer.ts` again** once the stories above are in, and correct the table. A decision that one of them took away is dropped from this plan.
2. **Hold what there is.** A count of the statements that staging a change of 200 pages sends, and a site of 200, with `tests/support/query-count.ts`. `1101`'s count, named here before, is of types.
3. **`staged-page.ts`: `fieldsToTake({before, after, now, others, drafted, live, stays, goesUp, published})`** gives the fields taken, those that differ and how many were kept back, in today's order. A field that differs isn't a conflict yet: the caller asks `excused` only where something differs, and then either takes it or says so.
4. **`stagedStanding({page, now, after, live, binned, taken, madeHere})`** gives one of: publish these languages, bring back, take down, in conflict, leave.
5. **`orderToStage(now, order, locked)`** gives nothing, a clash or the new order; `stageOrder` reads and writes. **`namesShared(brought, below, made)`** gives the pages that may be in conflict; `namesMet` asks `alreadySo` of those only, as now.
6. **`staging-record.ts`: `stagedEntry(before, change, found)`** and **`stagingNotes(…)`** out of `stageInto`, and **`refusedAs(conflicts, skipped)`** for the shape. The outright refusals become small functions, one each (`workflowsCarried`, `sentBackInto`, `groupsCarried`), and not one: reads stand between them, and one that refuses early must not wait for those.
7. **`site-difference.ts`: `siteDifference(base, after, options)`**, `foldersNeeded(pages, folders)`, `leftAsHereNotes(…)` and `whichWorkspace(named, earlier, yours)` out of `stageSite`. `stageAgain` is given `siteDifference` with its options, as it is given the closure today.
8. The loops of `stageInto` and `stagePage`, and the rest of `stageSite`, are left for `1095` and `1185`. All three stay on `1186`'s list, shorter.

**Tables of cases.** `fieldsToTake`: a field changed there alone, here alone, in both alike and differently; as an earlier change left it; as the draft has it; in a language that isn't published; not live here; staying in the bin. `stagedStanding`: published there and not here, here and not there, both, in one language, in the bin, made in this workspace. `orderToStage`: in order already, moved there, moved here, an item only one side has. `namesShared`: two brought together, one beside another of the site's, a rename, one language.

**Risk.** `stagingJob` (3514) holds what changes while a change is staged: orders, the bin, the read-ahead. Nothing lifted may keep any of it. A refusal before the workspace opens leaves nothing, and one after must `undo`: `tests/staging-refused.test.ts`.

**Pinned today by** `change-transfer.test.ts`, `site-staging.test.ts`, `site-staging-again.test.ts`, `staging-refused.test.ts`, `staged-back-in-its-place.test.ts`, `staged-made-then-down.test.ts`, `staged-draft-stays-behind.test.ts`, `page-names.test.ts` and `linked-workspaces.test.ts`.

## Acceptance criteria

- [ ] Each function named is at the top of a file, with a table and no site.
- [ ] `wholly` still builds the factory again on the transaction, and a refusal after the workspace opens still calls `undo`: `tests/staging-refused.test.ts` passes unchanged.
- [ ] The statements a staging sends are no more than before, held by a count on both databases, made before the first change.
- [ ] A random run of twenty minutes with the second site, on each database, finds nothing.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
