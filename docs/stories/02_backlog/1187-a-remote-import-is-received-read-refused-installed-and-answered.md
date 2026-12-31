# 1187 — A remote import is received, read, refused, installed and answered, each apart

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the remote protocol's import to be five steps, with its refusals a function of what the bundle carries, so that its refusals can be tried without a site, and the jobs, bundles and trust rules can be read alone.

## Context

Item 1 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `createRemote` (`packages/server/src/remote.ts:407`) is 2,419 lines with 48 functions inside; `applyBundle` (1347) is 202 lines nested five deep. About half of what is inside could be lifted and a quarter is pure: `applyOptions` (1286), `mediaKeyOf` (2353), `ciRun` (533), `ruleView` (873), `passphraseProblem` (1213), `pushRefusal` (2372), the view in `describe` (1012), the refusals in `decide` (2102) and in `revertBundleRun` (1867). Every test of it starts a site (`remote.test.ts`, `remote-apply.test.ts`, `remote-ci.test.ts`).

Faults read here, each for its own story and not mended by this one: options that aren't JSON are taken as none; a failure while receiving is answered as too large; the `environments` answer leaves workflows out of whether a push is allowed.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `remote-decisions.ts`: `applyOptions(header)`, `bundleRefusal(carries, level, rights)`, the three answers of `applyBundle`, `pushRefusal`, `jobView`, with a table for each.
2. `applyBundle` as `receive → read → bundleRefusal → check or install → answer`.
3. One small object for who may do what (`atLeast`, `notAtLevel`, `mayChange`), asked each time and never copied, as the level is in an `AsyncLocalStorage`.
4. `remote-jobs.ts` (about 500 lines), `remote-bundles.ts` (about 700) and `remote-trust.ts` (about 160), each given that object and what it captures today.
5. `mayPush` and `mayChange` become one; the check for reading the environment, written four times, one.

**What may break.** The order of refusals decides which code a client sees. `applyBundle` lets go of what it read before the cache is built, to save memory, and its `finally` removes the files. A job's passphrase lives only in the closure or sealed on its row.

## Acceptance criteria

- [ ] `applyBundle` is the five steps, none nested more than three deep, and its refusals and answers are functions tried by a table with no site.
- [ ] The jobs, the bundles and the trust rules are a file each, and `createRemote` holds the route tables, the wiring and what is left.
- [ ] The order of refusals is as it was: a test holds the code a client sees for each, before the first change.
- [ ] `tests/remote-conformance.test.ts` passes unchanged, and so does a site on the release before against this one.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
