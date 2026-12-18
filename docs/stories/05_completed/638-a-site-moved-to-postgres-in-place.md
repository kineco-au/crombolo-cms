# 638 — A site moved to Postgres in place

**Epic:** P — The command line · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** —

## Story

As a developer whose site began on SQLite, I want one command that moves it to Postgres in the same
folder, users and members included, so that my repository and my history stay where they are.

## Context

Found writing the Run on Postgres walkthrough (`613`): no command switches an existing site to
Postgres. The walkthrough exports the site, makes a second site in another folder with `--postgres`
and imports into it. Users and members stay behind, since moving them needs a passphrase, and the
reader's git repository is the old folder.

## Decisions

Taken 2026-12-18:

1. **Table by table:** every table copied through the data layer, in batches, onto a Postgres
   database the same migrations have run on, and the counts checked after. Chosen over export and
   import, which lose people, history and workspaces.
2. **The SQLite file is kept,** renamed `crombolo.sqlite.moved` with its `-wal` and `-shm`, until the
   reader removes it; moving back is renaming it and resetting `.env`.

## Plan

- `crombolo database move --to postgres [--url <url>]`: checks the target is empty, copies every
  table, writes `CROMBOLO_DB` and `CROMBOLO_POSTGRES_URL` to `.env`, and checks the counts match.
- `--dry-run` says what it would copy.
- The Run on Postgres walkthrough moves to it.

## Tests

- A SQLite site with pages, media, users, members, history and a workspace moves, and every table's
  rows match.
- A target that is not empty is refused, changing nothing.

## Acceptance criteria

- [x] `crombolo database move --to postgres` moves a site in its own folder, people and history
      included.
- [x] The Run on Postgres walkthrough uses it, and its test passes.

## Where it is

**Built (2026-12-18).** `crombolo database move --to postgres [--url] [--dry-run] [--yes]`.

- **Refused, changing nothing:** a site already on Postgres or running, upgrade steps pending, a target
  holding any table, an installed extension's own tables (which a move cannot make without running it),
  or a `.moved` file already there.
- **The copy** (`packages/data/src/table-copy.ts`): the target migrated as a new Postgres site, then each
  table cleared and filled in batches through Kysely, its foreign keys dropped and added back so every
  row is checked, each identity moved past the highest id, values converted by the target column's type.
  The dialect's `bulkLoad` holds the catalogue queries.
- **The counts** of every table are compared; on a mismatch or error it drops what it made and the site
  stays on SQLite, so a retry is not blocked by leftovers.
- **On success** `.env` gets `CROMBOLO_DB` and `CROMBOLO_POSTGRES_URL`, every other line kept, and the
  SQLite files are renamed `*.moved`. It writes no audit entry, which would make a new SQLite file.

Tests: `tests/database-move.test.ts`, the moves on Postgres only (`docs/testing.md`).
