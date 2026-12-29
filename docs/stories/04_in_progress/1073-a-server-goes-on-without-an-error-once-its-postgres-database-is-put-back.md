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

- [ ] A test shows each fault first, committed failing.
- [ ] A read refused so outside a transaction is asked again on a fresh statement, and answers. Inside a transaction it is not asked again by itself: what was begun is taken back and, where it only read, run again.
- [ ] No write is made twice.
- [ ] The test of `1001` makes the tables again, as `pg_restore` does.
- [ ] A table changed by an upgrade beside a running server is tried as well.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
