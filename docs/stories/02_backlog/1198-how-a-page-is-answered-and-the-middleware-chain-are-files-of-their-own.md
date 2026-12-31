# 1198 — How a page is answered, and the middleware chain, are files of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197

## Story

As a maintainer, I want the answering of a page and the chain of middleware out of `createServer`, so that the two largest parts of a request are read alone.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its second part, after `1197`. Page answers are 10060-11120 in `server.ts`, about 1,000 lines: `renderPageOnce`, `statusResponse`, `renderNotFoundPage`, `unchangedPage`. The `switch` in `renderPageOnce` (10736) has one branch for each result; its `ok` branch decides private, no-store or cacheable, and `noTemplate` (10869) and `default` (10949) end in the same "not found". The middleware chain is 5779-6510, about 700 lines.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `page-answers.ts`: `pageAnswer(result, …)` with a pure `keptHow(…)` for private, no-store or cacheable, and one "not found" for both branches.
2. `middleware-chain.ts`, given `previewChain` and the member and render functions.
3. What is remembered by a request's identity (5577, 5652, 5912) moves with the code that reads it, and `answer` (4167) and `forSite`, which make new requests, are named in each file as doing so.

**What may break.** Results are kept by a request's identity, and some functions make a new request: a split that passes the wrong one loses what was remembered, or leaks it. A page's cache headers are what stops a private page being kept by a proxy.

## Acceptance criteria

- [ ] A page's caching is decided by `keptHow`, tried by a table with no site.
- [ ] `answerRequest` nests the writer, the audit and the conflict scopes in the order it did.
- [ ] `tests/middleware.test.ts`, `cache-headers.test.ts` and `preview-link.test.ts` pass unchanged, and the browser suite passes.
- [ ] The load tests are no slower than `951` would notice.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
