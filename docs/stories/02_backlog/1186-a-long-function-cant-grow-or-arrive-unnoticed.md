# 1186 — A long function can’t grow, or arrive, unnoticed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1100

## Story

As a maintainer, I want a test that knows every long function and its length, so that the ones that are split stay split, and a new one is a choice somebody made.

## Context

Item 17 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and the first of its stories to be built, so that each of the others shortens its list.

The measuring was done once, by a script outside the repository: 26,936 functions, 444 of 60 own lines or more, 58 of 150 or more. A function's own lines leave out the functions written inside it.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `scripts/long-functions.ts`: reads `packages/*/src` and the plugin with the TypeScript the repo already has, and gives each function's file, name, own lines and lines in all. `bun run long-functions` prints the list; `--write` rewrites the kept one.
2. `tests/long-functions.json`: every function of **150** own lines or more, with its length. Decided by the maintainer, 2026-12-31, with the proposal.
3. `tests/long-functions.test.ts` fails where a listed one has grown by more than five lines, or one not listed has reached 150. It says which, and how to split it or, where long is right (a table of routes, a migration, an ordered start-up), how to add it with a line saying why.
4. A function that has shrunk fails nothing: the list is brought down with `--write` by the story that shrank it.
5. `docs/development.md`, a short section: read, decide, write, and this test.

**What may break.** Nothing in the product. A test that is too strict is turned off by people: the five lines of slack, and a reason for each exception, are there for that.

## Acceptance criteria

- [ ] `bun run long-functions` lists each function with its own lines, and agrees with the proposal's counts to within what has changed since.
- [ ] The test fails for a listed function that grew and for a new one of 150 lines, tried by a fixture, and passes for one that shrank.
- [ ] Each one left long on purpose has its reason in the list.
- [ ] The test takes under ten seconds and starts no site.
- [ ] `docs/development.md` says how the code is to be shaped and what the test asks.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
