# 1195 — What staging again would lose, and the order it leaves, are functions

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the check for lost edits and the plan of orders in staging again to be functions, so that an import staged twice is tried as a table.

## Context

The first step of item 9 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `stageOn` (`packages/server/src/staging-again.ts:511`) is 274 lines with 90 branches. `whatWasLost` (1030-1096) reads nothing already; the order plans (1144-1189) are pure once each parent's orders are read; crediting the source with what still stands (590-612) changes its inputs today; the entries after (787-816) and the notes (857-876) are pure.

The writes are left for `1185`, which names staging again.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `whatWasLost({edits, own, after, delta, decided, came})`, `orderPlans(…)`, `creditSource(before, own, asked, came)` returning new values, `entriesAfter(…)` and the notes, in `staging-again-decisions.ts`.
2. They return clashes; only `stageOn` stops, as stopping throws to undo the transaction.
3. A table: an edit kept, an edit the file overwrote, a page moved here and there, a page deleted there and edited here.

**What may break.** `stop` throws to undo the transaction, so a pure part that stopped would leave a half-read state looking like a refusal. Clashes stay before the writes at 708.

## Acceptance criteria

- [ ] The functions are tried by a table with no site, and none of them throws to stop.
- [ ] Clashes are still found before the first write: `tests/site-staging-again.test.ts` and `import-again.test.ts` pass unchanged.
- [ ] `creditSource` changes none of its arguments.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
