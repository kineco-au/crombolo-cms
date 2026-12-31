# 1200 — The ways into a workspace are one file

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197, 1184

## Story

As a maintainer, I want what decides whether a request is for Main, a workspace or a preview in one file, so that the order of its gates, a security rule, is read in one place.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its last part. Lines 4919-5720 of `server.ts`, about 800: the preview secret, share links, the cookie a link is swapped for, a workspace's own site. Swapping a link for a cookie is written for Main (5150) and for a workspace (inside 5248).

It goes after `1184`, which looks the workspace of a request up in one place, and `1091`, which has every route say what it asks.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. The gates of `route` (4192) and `inWorkspaceSite` (5248), in order, written here as a table before anything moves: what each lets through and refuses.
2. `ways-in.ts`, given `previewSecret`, `db`, `workspaceSites`, `workspacesApi` and the two `WeakMap`s, asking `1184`'s function for the workspace.
3. One swap of a link for a cookie.
4. A test for each row of the table, kept.

**What may break.** The order of the gates is a security rule. This is the one part of `server.ts` where a mistake lets someone in, so it goes last and stands on `1034`'s tests.

## Acceptance criteria

- [ ] The gates are asked in the order of the table, and a test fails for each that is moved.
- [ ] A link is swapped for a cookie by one function, for Main and for a workspace.
- [ ] Nobody reaches a workspace, a preview or a file of one that they couldn't before: every way in is tried as every kind of person (`1034`).
- [ ] `tests/preview-link.test.ts` and the share-link tests pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
