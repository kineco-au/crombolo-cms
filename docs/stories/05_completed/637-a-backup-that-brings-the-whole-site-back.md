# 637 — A backup that brings the whole site back

**Epic:** P — The command line · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** —

## Story

As a developer, I want one command that backs up my site and one that restores it, users, members
and settings included, so that I can undo a bad day without knowing how the database is kept.

## Context

Found writing the Back up and restore walkthrough (`613`):

- **A whole-site file is the only copy the command line makes and brings back** (`site export`,
  `site import --replace`), and `docs/operations.md` says it is "not a replacement for a database
  backup". It leaves out users, members, settings, domains and the secret key; site data comes only
  with a passphrase.
- **The automatic backups cannot be found again.** `backupBefore` writes a `.bak` beside a SQLite
  file before each write, and runs `CROMBOLO_PG_DUMP` on Postgres. No command lists them or puts
  one back.

## Decisions

Taken 2026-12-18:

1. **A backup is the database itself,** a SQLite copy made with `VACUUM INTO` or a `pg_dump` on
   Postgres, with the site's files and media beside it, in one file. It brings a site back on the
   same kind of database. Chosen over a sealed whole-site file, which loses history and workspaces.
2. **Kept in `backups/`** in the site, git-ignored, the newest ten; `--keep <n>` changes the count,
   and `CROMBOLO_BACKUPS_DIR` puts them elsewhere.
3. **The automatic backups are these:** the one before an upgrade, an import or a purge is written
   the same way, into `backups/`, named by what it came before, and counts toward the ten. The
   `.bak` files beside a SQLite file go.
4. **Postgres tools from the machine, or through Docker:** `pg_dump` and `pg_restore` from the
   `PATH` (`CROMBOLO_PG_DUMP` still overrides the dump); where they are missing and Docker runs, in a
   `postgres` image of the server's version; otherwise refused, saying what to install.

## Plan

- `crombolo backup [--note <text>]`, `crombolo backup list`, `crombolo restore <backup> [--yes]`.
- A restore takes a backup of what is there first, so it can itself be undone.
- The Back up and restore walkthrough moves to these commands.

## Tests

- A backup and restore on both databases brings back pages, users, members, settings and media.
- A restore takes a backup first; `backup list` shows both, newest first.
- A backup of a SQLite site holds a write still in the write-ahead log.

## Acceptance criteria

- [x] `crombolo backup`, `backup list` and `restore` work on SQLite and Postgres.
- [x] Users, members, settings, domains and the secret key come back with the content.
- [x] The automatic backups before a write are listed and can be restored.
- [x] The Back up and restore walkthrough uses them, and its test passes on both databases.

## Where it is

**Built (2026-12-18).** `crombolo backup [--note] [--keep]`, `backup list` and `restore <backup>|--last
[--yes]`. A backup is one `.tgz` in `backups/`: a `backup.json` manifest, the database (a `VACUUM INTO`
copy with the site's own SQLite files, or a `pg_dump --format=custom`), the site's files and its media
when on this disk. The folder is 0700, each file 0600; `init` and `backup` put `backups/` in
`.gitignore`. `CROMBOLO_BACKUPS_DIR` moves it.

- **The secret key stays in `.env`,** which restore never touches: a file holding the database and the
  key would open every sealed value to whoever gets it. The manifest keeps the key's fingerprint, and a
  restore under a different key warns that sealed settings will not read.
- **The automatic backups** before an upgrade, a fix, an import, a revert and a purge are the same kind,
  named for what they came before. The `.bak` files are gone. `CROMBOLO_PG_DUMP` still replaces the
  automatic one on Postgres, and `--backup-taken` still skips it.
- **Postgres tools:** `pg_dump`/`pg_restore` from the `PATH` when at least the server's major version,
  else in `postgres:<major>` through Docker, else refused naming what to install
  (`packages/server/src/pg-tools.ts`). A restore drops tables the backup did not have, then
  `pg_restore --clean --single-transaction`.
- **A restore** takes a backup of the site first, so `restore --last` undoes it, and is refused while
  `crombolo start` serves the site.
- **Local sites only:** a hosted site is backed up by its host. Remote media is not copied, and says so.
- **No sign-in asked,** as `upgrade`: agreed 2026-12-18 on the condition that they reach only the site
  in this folder. None takes `--profile`, which a test holds.

Tests: `tests/backup.test.ts`. Its whole round trip on Postgres needs `pg_dump` or Docker, which the
local test container lacks: it runs in CI, and was run by hand against Postgres 18, both from the
`PATH` and through Docker.
