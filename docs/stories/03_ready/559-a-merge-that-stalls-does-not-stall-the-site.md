# 559 — A merge that stalls does not stall the site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As a site's owner, I want a merge that cannot finish to fail on its own within a bounded time,
releasing what it holds, so that one stalled merge never leaves the rest of the site's requests
waiting until its node is restarted.

## Context

Seen once on 0.97.1 (Postgres, one api node, the default pool of 5 connections), on a site
with `CROMBOLO_CONTENT=locked` that takes its content by change. Not reproduced since, on the
same site, after a restart.

- 16:58:50 — a client stages a change of one page (`PUT <plugin>/api/changes?stage=true`,
  200 in 0.2s), reads the merge preview (`GET <plugin>/api/workspaces/{key}/merge`, 200 in
  0.1s), and merges (`POST …/merge`). About 60 earlier merges on the same site, the same day,
  each took under a second.
- From 16:59, every other request to that node waits: the management API, `api/maintenance`,
  `api/notices/mine`, `api/change-report`. A proxy in front gives up on each after about 12s.
  `/health` keeps answering.
- 17:04:25 — the merge's client gives up after 334s (the proxy records a 499).
- 17:05:55 — anonymous requests are answered again, but from then on every
  `POST /umbraco/management/api/v1/security/back-office/token` (client credentials) and every
  `POST <plugin>/remote/v1/token` hangs for 5 to 6 minutes until its client gives up. Each
  retry for over an hour does the same. A person's sign-in callback takes 9 to 10s.
- The database shows no lock waits and almost no load the whole time (Performance Insights:
  CPU only, around 0.001 average active sessions). The node holds the same number of
  connections throughout.
- Restarting the node clears it. The same merge afterwards takes under a second.

The node logs nothing for the merge or the hung requests. So whatever the merge waited on
holds something in-process that the token routes also need, and it is not released when the
merge's client goes away.

## Acceptance criteria

- [ ] The cause is found, or the conditions that could produce this are named (a lock-queue
      holder that never settles, a pooled connection held by a request whose client is gone,
      an await without a bound inside a held lock), with a test reproducing it where possible.
- [ ] A merge that can't finish fails within a bounded time with a problem saying so, and
      releases every lock and connection it holds.
- [ ] A request waiting for a pooled connection or an in-process lock gives up within a
      bounded time with a "busy" problem rather than waiting indefinitely.
- [ ] The node logs, at warning, a request holding a content lock past its bound: which route,
      which lock, for how long.

## Found in planning (likely cause, not reproduced)

- **The pool ran dry.** On Postgres each `withLock` opens its own transaction for its advisory
  lock (`packages/data/src/locks.ts` ~150): a merge nests Schema, MediaTree and ContentTree and
  its own transaction (`workspace-merge-run.ts` ~409), 4 of the pool's 5 connections. A root-db
  read inside it (approvals' `publishRefusal`) or one competing transaction needs a fifth, and
  nothing bounds waiting for one (`database.ts` ~346: `new SQL({ url, max })`, no acquire,
  statement or idle-in-transaction timeout). Every DB request then waits; anonymous pages,
  served from cache, recover; token routes, which need only the pool, hang.
- `LockQueue` bounds the wait (15s) but not the hold; no route watches `request.signal`.
- Also unbounded: the issuer discovery fetch in `remote-ci.ts` (~72) and `publishSchema`.

## Decided in planning

- **The merge takes its advisory locks on its own transaction**, not a connection per lock.
- **Limits (standard):** waiting for a pooled connection 15s, then a `busy` problem (as a
  content lock's wait); a merge, or any request holding a content lock, 2 minutes, then rolled
  back, with a warning logged naming the route, the lock and how long it held it; a
  transaction idle with nothing running, 60s (`idle_in_transaction_session_timeout`), and a
  statement bound, set on each connection. No new setting.
- A merge cut off is rolled back whole; files it writes before commit are written after it, or
  restored, so a rolled-back merge leaves none behind.
- Outbound fetches named above get `AbortSignal.timeout`.
- Tests: a lock held past its bound is refused and logged; a merge past its bound rolls back
  and frees its connections; with the pool exhausted, a request answers `busy` in bounded
  time (Postgres), and the token route still answers once the holder is gone.
