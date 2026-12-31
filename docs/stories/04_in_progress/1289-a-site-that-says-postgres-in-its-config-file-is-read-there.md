# 1289 — A site that says Postgres in its config file is read there by every command

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone whose site says `dialect: 'postgres'` in `crombolo.config.ts`, I want every command to act on that database, so that what a command tells me is true of my site.

## Context

A site's database is chosen by `CROMBOLO_DB`, or by `dialect` in `crombolo.config.ts`. Where only the config file said it, the site itself ran on Postgres. Several commands opened a database by the environment alone, which said nothing, and so used SQLite: an empty `crombolo.sqlite`, made there and then in the site's folder.

## Acceptance criteria

- [ ] `status`, `audit list`, `upgrade` with its check, plan and ledger, `maintenance`, the purge of an extension's data and `restore` act on the database the config names.
- [ ] A command's own entry in the audit log is kept there.
- [ ] No SQLite file is made in the folder of a site on Postgres.
- [ ] A test refuses a database opened for a site without the dialect its config says.
