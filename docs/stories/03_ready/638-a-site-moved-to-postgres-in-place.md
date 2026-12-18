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

- [ ] `crombolo database move --to postgres` moves a site in its own folder, people and history
      included.
- [ ] The Run on Postgres walkthrough uses it, and its test passes.
