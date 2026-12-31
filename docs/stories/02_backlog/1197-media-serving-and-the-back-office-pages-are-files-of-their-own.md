# 1197 — Media serving and the back office’s pages are files of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the first seams of `server.ts` cut, and its small decisions lifted, so that `createServer` begins to be read in parts.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its first part. `createServer` (`packages/server/src/server.ts:1049`) is 10,243 lines: about 7,400 of some 305 functions inside it, 2,050 of wiring, 400 of start-up, 230 of route tables. The wiring and the tables are fine. It is reached through some 470 test files, each starting a site.

Pure already, by reading: the rules of `health` (3397), `finishChain` (6445), `assertSiteTarget` (6404), `pageLifetime` (10417), `typesWrite` (9048), `formsReadOnlyBecause` (8454), `asksForLink` (5331), `carriesSharedWayIn` (5239), `missingPage` (4345), what is audited (6514). Media serving (9570-9790, about 220 lines) is the cleanest seam; the back office's pages are 9298-9500.

Written more than once: "sign in first, then come back" three times (9380, 9401, 9426), with `site-access.ts:56` building the same address; the pattern for files that carry script twice (9642, 9677); finding a value that names a file twice (5407, 5423).

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `server-decisions.ts`: the ten above, each with a table. `health` takes a state object.
2. `media-serving.ts`: `createMediaServing({store, images, cache, access, caching, callerOf, fileChecks})`, with its headers and who-may-see rule a function of facts already fetched.
3. `backoffice-pages.ts`, with one maker of the sign-in address.
4. One pattern for files that carry script, and one finder of a value that names a file.

**What may break.** `cache` and `renderer` (1230) are proxies that answer for the workspace in scope, and `sharedCache` and `sharedRenderer` are Main's: passing the wrong one would show one workspace's content in another, with no error. Function declarations are hoisted and used before they are written.

## Acceptance criteria

- [ ] The ten decisions are tried by tables with no site.
- [ ] Media is served by its own file: `tests/media-access.test.ts` and `cache-headers.test.ts` pass unchanged, and a response's headers are the same for the twelve cases a test holds from before.
- [ ] `cache` and `renderer`, which answer for the workspace in scope, are never swapped for Main's: each file is given the one it had.
- [ ] `createServer` is shorter by what moved, with the figures here.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
