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

- [x] The cause is found, or the conditions that could produce this are named (a lock-queue
      holder that never settles, a pooled connection held by a request whose client is gone,
      an await without a bound inside a held lock), with a test reproducing it where possible.
- [x] A merge that can't finish fails within a bounded time with a problem saying so, and
      releases every lock and connection it holds.
- [x] A request waiting for a pooled connection or an in-process lock gives up within a
      bounded time with a "busy" problem rather than waiting indefinitely.
- [x] The node logs, at warning, a request holding a content lock past its bound: which route,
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

## Built

**The conditions, as far as the code shows them** (not reproduced from the site itself): on
Postgres every `withLock` opened a transaction of its own for its advisory lock, so a merge
with files held four of the pool's five connections (Schema, MediaTree, ContentTree, its own
transaction), and needed a fifth for any root-db read inside it (`publishRefusal`'s, the
gate's). Nothing bounded waiting for a pooled connection: Bun's pool queues a statement for
as long as the pool stays full, which matches the token routes' hang, with no lock wait in
the database and nothing logged. Nothing bounded a hold either (`LockQueue` bounds only the
wait), no route watches `request.signal`, so a client giving up released nothing, and
Postgres would not end a connection left idle in a transaction. Which await the merge stalled
on is not known; every one of these is now bounded, and the tests reproduce the full pool.

- **One connection for a chain's locks** (`data/locks.ts`). Inside a transaction a lock is
  taken on that transaction's connection, with the transaction's own `lock_timeout` put back
  after. The first lock a chain takes opens the transaction the rest join, so a merge holds
  two connections: its locks' and its own transaction's. A root-db transaction inside a lock
  still opens its own, so commit-then-read code keeps seeing what it committed.
- **Waiting for a connection** (`data/database.ts`). Outside a transaction, every Postgres
  statement and transaction reserves its connection with `AbortSignal.timeout` at the content
  lock's wait (`CROMBOLO_LOCK_TIMEOUT_SECONDS`, 15s), then throws `ContentBusyError('pool')`:
  the same 503 `Busy` and words as a lock's wait. The server answers any busy error that
  leaves a route that way (it did only for the Management API), and logs a pool wait given
  up at warning with its route.
- **Holding a lock** (`inRequest`, `heldAtMost`). The server runs each request under
  `inRequest(route)`; the first content lock it takes may be held 2 minutes
  (`DEFAULT_LOCK_HOLD_MS`, injectable per call for tests). Past it the request rejects with
  `ContentBusyError('heldTooLong')`, the chain's cut-off signal aborts, every transaction the
  chain began is rolled back (`untilCutOff`), and the chain may take no further lock or
  transaction; a SQLite transaction's handle now refuses statements once it has ended, as
  Postgres's already did. `db.locks.onHeldTooLong` tells the server, which logs the route,
  the lock and the seconds held. Work outside a request, and the `KeyValues` lock
  migrations hold, are not bounded.
- **In every Postgres transaction crombolo opens** `statement_timeout` 5 minutes and
  `idle_in_transaction_session_timeout` 60s (`POSTGRES_TRANSACTION_LIMITS`), set in one
  `set_config(…, true)` statement at its start; a lock that opens the transaction sets its
  `lock_timeout` in the same statement (`transactionWith`). Per transaction rather than as
  connection startup parameters, so they hold behind any pooler (PgBouncer, RDS Proxy); a
  single statement outside a transaction gets no database-side limit, which is accepted.
  Five minutes is well beyond any query of ours; a migration step lifts both with
  `SET LOCAL` for its own transaction, so a long migration is not cut.
- **A merge's files** (`MergeUndo`). `WorkspaceFileMerging.apply` takes the merge's undo and
  writes each file, and the node's schema state, through `undo.keep`, so what it wrote is
  put back even when `apply` itself is the part that stalls or throws; once undone, any
  later write is refused. A revert's file writes (`changes-api.ts`) use one too, and are put
  back if their transaction fails, where they were left before.
- **Outbound calls**: a CI issuer's discovery fetch and its JWKS 10s (`ISSUER_TIMEOUT_MS`;
  jose's own default was already 5s), each schema store call in `publishSchema` 30s
  (`SCHEMA_STORE_TIMEOUT_MS`).

New copy: "This took too long, so nothing was changed. Try again in a moment." (503); log
lines "{route} held the {lock} lock for {seconds}s, so its work was undone" and "{route}
gave up waiting for a database connection"; "The schema store did not answer within
{n}s."; "The merge was undone, so it writes nothing more."; "This transaction has ended."

Tests: `tests/held-locks.test.ts` (a lock held past its bound is refused, logged and freed;
not bounded outside a request or for migrations; what it did is rolled back and it can do no
more; a merge past its bound is rolled back whole, files too, and frees its connections; on
Postgres, a full pool answers busy in bounded time, the token route answers busy and then
200 once the holder lets go, and a stalled merge holds at most two connections), plus a
bound each in `remote-ci.test.ts` and `schema-store.test.ts`.
