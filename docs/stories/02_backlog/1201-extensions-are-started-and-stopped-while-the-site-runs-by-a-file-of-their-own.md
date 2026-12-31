# 1201 — Extensions are started and stopped while the site runs by a file of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want what a running site does to an extension decided by a function, and the code that does it in its own file, so that start-up reads as its ordered steps.

## Context

Item 13 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `createCore` (`packages/server/src/core.ts:306`) is 1,775 lines: about 870 of wiring, 410 of some 30 functions, 315 of start-up, 180 of what it returns. It is an ordered start-up and most of its length is fine. No test calls it: it is reached through `createServer`.

`reconcile` (1360) decides stop, unmount, restart, start or leave. The start-up problems of bundles, middleware and the site (385) return a list. The checks of a bundle, its events and its media folders are written for start-up (386, and after 1190) and again in `startLive` (1302). `onMissed` (1552) and `onPutBack` (1560) are `1182`'s.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `startupProblems(config, packages)` and `extensionStep(state, running, wanted)`, with tables.
2. `live-extensions.ts` (1208-1415, about 210 lines): `tablesOf`, `takeOut`, `unmount`, `startLive`, `reconcile`, `settle`, `settingsMissed`, owning `retiring` and `settling` and given one object for the lists it shares.
3. One check of a bundle for start-up and for `startLive`.
4. The bundle host (1076-1190) as a file.
5. The start-up's phases named as functions called in order, and no further.

**What may break.** The order is the contract: bundles are checked before the database is touched, tables open before grants, unfinished publishes are put right before the schema is read. `config.bundles` is replaced during start-up and then changed in place.

## Acceptance criteria

- [ ] `extensionStep` and `startupProblems` are tried by tables with no site.
- [ ] Extensions are installed, updated and removed on a running site as before: `tests/extension-*.test.ts` pass unchanged.
- [ ] Start-up does its steps in the order it did, held by a test of what is logged.
- [ ] Nothing is awaited between `takeOut` and the new mount.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
