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

- [ ] `crombolo backup`, `backup list` and `restore` work on SQLite and Postgres.
- [ ] Users, members, settings, domains and the secret key come back with the content.
- [ ] The automatic backups before a write are listed and can be restored.
- [ ] The Back up and restore walkthrough uses them, and its test passes on both databases.
