# 1199 — The back office’s own handlers are a file for each family

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197

## Story

As a maintainer, I want the 85 `api…` handlers inside `createServer` moved out by family, so that a handler is found by what it is for.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its third part, after `1197`. About 85 handlers are written between 6545 and 8990 of `server.ts`, some 2,400 lines. `seo`, `changesApi` and `workspacesApi` are files already and show the pattern. `apiExtensions` (7019) goes first. What isn't audited is a list of paths (4024, 6514) kept apart from the route table; `1091` could carry it.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. The families, listed here with their lines, and what each captures.
2. One file for each, `createXApi({…})`, a commit each, starting with extensions.
3. The route table names the same handlers in the same order.
4. In each, a decision that depends on its arguments alone is lifted, with a table.

**What may break.** A handler that captured a value which changes later would, moved, hold the value as it was when the file was made. Each family is given functions that read such a value, not the value.

## Acceptance criteria

- [ ] No handler is written inside `createServer`: a test over the source fails where one is.
- [ ] The route table is the same, route for route: a test holds the list of methods and paths from before.
- [ ] What is audited is the same for every route.
- [ ] `createServer` is under 5,000 lines in all, with the figures here.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
