# 1073 — A server goes on without an error once its Postgres database is put back

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 952

## Story

As somebody who runs a site on Postgres, I want visitors to get their pages while a backup is put back, so that a restore doesn't show them errors.

## Context

Found while `952` was built, 2026-12-30, once `crombolo restore` could be tried on Postgres.

`pg_restore` drops the tables and makes them again. A server that runs meanwhile has statements prepared for the old ones, and Postgres refuses each with *cached plan must not change result type*. The server gets over it by itself, in 0.5 to 6.7 seconds in the test, and later with more connections or less traffic. The test of `1001` (`tests/support/put-back.ts`) empties and fills the tables, and doesn't make them again, so it didn't show it.

The place is `PostgresDb` in `packages/data/src/database.ts`. `docs/operations.md` has a line about it, to be put right.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A read refused so outside a transaction is asked again on a fresh statement, and answers. Inside a transaction it is not asked again by itself: what was begun is taken back and, where it only read, run again.
- [x] No write is made twice.
- [x] The test of `1001` makes the tables again, as `pg_restore` does.
- [x] A table changed by an upgrade beside a running server is tried as well.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

- **`tests/support/put-back.ts` makes the tables again,** and the extension `citext` with them, as `pg_restore --clean` does. With tables alone made again nothing failed on this version of Bun outside a transaction: the refusal that visitors met is `cache lookup failed for type …`, as the type `citext` has another number afterwards. *Cached plan must not change result type* was met inside transactions, and by a page of the site.
- On Postgres 7 of the 12 tests in `tests/table-made-again.test.ts` and `tests/database-put-back.test.ts` failed: reads by a pool that had them prepared, transactions that only read, and the pages visitors asked for while the database was put back. On SQLite nothing failed, and the tests stay on both.

## Implementation

- **`packages/data/src/database.ts`** knows both refusals (`isStale`). The first one makes every statement of the pool a new one, by a comment with a number at its end, so each connection prepares it again and none has to be closed.
- **Outside a transaction** a statement refused so is asked again, up to five times. Postgres refuses it before it does anything, so a write asked again is made once.
- **Inside a transaction** nothing is asked again by itself. The transaction is taken back, and where it and all in it only read, it is run again whole. One that wrote, or that locked rows (`FOR UPDATE`, `FOR SHARE`), fails as before and says so; so does one that holds a lock of ours.
- **A table changed by an upgrade beside a running server** is tried in `tests/table-made-again.test.ts`, with a column added under statements that read every column.
- **The pairs and sequences of 938:** nothing joins them, as no operation is added and none does anything else than before.
- No new command. `docs/operations.md` and `docs/architecture.md` say what a server does.
