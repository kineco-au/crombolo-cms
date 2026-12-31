# 1195 — What staging again would lose, and the order it leaves, are functions

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the check for lost edits and the plan of orders in staging again to be functions, so that an import staged twice is tried as a table.

## Context

The first step of item 9 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `stageOn` (`packages/server/src/staging-again.ts:497`) is 688 lines, 306 its own.

**What it reads:** the workspace under its lock, what was staged last, the workspace's state now, the pages above each edit, Main's files, the orders. **What it writes:** what is taken back, files, the staged change, pages put live or taken down, orders, the record. **What it decides:**

- **Whose is what still stands** (after `own` is read): a field or file the workspace still has as the source staged it is the source's. It changes `asked` and `came` as it goes.
- **Clashes,** all found before "Written from here on".
- **The orders** (`ordersOf`): for each parent a plan, with a clash or "unknown", from Main's order, the workspace's, and what came before.
- **What was lost** (`check`): given the state after the writes, which edits are gone and what wasn't taken. It reads nothing already.
- **The entries kept** (`stagedNow`) and **the notes.**

The writes are left for `1185`, which waits for this one. `measuredFromMain` and `wentBack` read as they go and are left too.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** `1079`, in 0.118.0, sends orders with a change and names `orderShown` in this file. Step 1 reads the orders again after it; the rest is firm.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `ordersOf` again** once `1079` is in.
2. **`staging-again-decisions.ts`: `whatWasLost({edits, own, after, delta, decided, came})`**, which is `check` with what it captures as arguments. It answers clashes.
3. **`creditSource({before, own, asked, came, now})`** gives new `asked` and `came`. It copies the parts it changes and nothing else, as a whole site may be in them.
4. **`orderPlan(facts)`** for one parent. In: Main's order, the workspace's, what the source has, what it had, what was left. Out: a plan, with a clash or "unknown" where there is one. `ordersOf` reads the facts for each parent and asks. **`orderSettled(plan, now)`** gives the order to write; `settle` still reads the order again first, as pages have been written by then.
5. **`entriesAfter({entries, staging, unmade, undone, replacing})`** and **`notesAfter(…)`**.
6. They answer clashes; only `stageOn` stops, as stopping throws to undo the transaction.

**Tables of cases.** `whatWasLost`: an edit kept; one the file overwrote; one merged; a page that wasn't made; one that wasn't deleted; a file that wasn't written; a place; what is live. `creditSource`: a field still as staged, changed since, gone from the source, on a page that is new there. `orderPlan`: ordered there alone, here alone, in both alike and differently; a page added on each side; nothing known from before; the top level of Media and of the Library. `entriesAfter`: a page the source made and no longer brings.

**Risk.** A pure part that stopped would leave a half-read state looking like a refusal: none throws. Clashes stay before the first write. `stageOn` stays on `1186`'s list, shorter, until `1185`.

**Pinned today by** `site-staging-again.test.ts`, `import-again.test.ts`, `import-again-cli.test.ts` and `staged-imports-keep-edits.test.ts`. Orders are tried for pages and not for media, so `orderPlan`'s table has media.

## Acceptance criteria

- [ ] The functions are tried by a table with no site, and none of them throws to stop.
- [ ] Clashes are still found before the first write: `tests/site-staging-again.test.ts` and `import-again.test.ts` pass unchanged.
- [ ] `creditSource` changes none of its arguments.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
