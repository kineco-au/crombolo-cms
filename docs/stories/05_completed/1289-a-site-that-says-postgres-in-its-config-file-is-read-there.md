# 1289 — A site that says Postgres in its config file is read there by every command

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone whose site says `dialect: 'postgres'` in `crombolo.config.ts`, I want every command to act on that database, so that what a command tells me is true of my site.

## Context

A site's database is chosen by `CROMBOLO_DB`, or by `dialect` in `crombolo.config.ts`. Where only the config file said it, the site itself ran on Postgres. Several commands opened a database by the environment alone, which said nothing, and so used SQLite: an empty `crombolo.sqlite`, made there and then in the site's folder.

**Tried on 0.117.1**, on a site on Postgres with `dialect: 'postgres'` in its config and `CROMBOLO_DB` unset:

| Command | What it said | What was so |
| --- | --- | --- |
| `upgrade` | `applied CreateIdentityTables`, and so on for each of 181 | it upgraded the empty SQLite file; Postgres wasn't touched |
| `status`, before that | "reachable, not installed", "181 pending", "the database is not installed yet" | the site was installed and up to date |
| `status`, after it | "reachable", "up to date", "0 document(s)" | it had read the SQLite file, under the Postgres address |
| `maintenance pause --reason Moving` | "Editing paused: Moving, until resumed." | editing on the site was not paused |
| `maintenance status` | "Editing paused since …" | the same |
| `audit list` | "This database has no audit log yet." | the site had one |
| `upgrade check` | "181 automatic" | nothing was waiting |
| `upgrade ledger` | nothing | the site had a history |

`content find` and `backup` were right. What each command kept of itself in the audit log went to the SQLite file. By reading, `restore` looked there for servers still running, and so named none, and the purge of an extension's data found nothing to purge. With this mended, `restore` on such a site was tried beside a server on the same database, and named it.

**Who:** a site that says `dialect: 'postgres'` in `crombolo.config.ts` with no `CROMBOLO_DB` in its environment. The documents set `CROMBOLO_DB`, and with it everything was right. **Since** the first releases: `status` and `upgrade` from 0.3.0, `audit list` from 0.27.0. **Until this release:** set `CROMBOLO_DB=postgres`, delete the `crombolo.sqlite` that was made in the site's folder, and run `upgrade` again.

## Built

Each command gives the database it opens the dialect its site's config says: `status` and `restore`'s look for running servers in the server package, and in the command line `upgrade` with its check, plan, ledger and apply, the plans for converting forms, `maintenance`, `audit list`, the audit entry of each command, and the purge.

`tests/postgres-in-config-cli.test.ts` refuses a `connect` in either package that names a file and no dialect, on both databases. On Postgres it runs the commands on such a site. All of it failed first, and a `crombolo.sqlite` was made.

## Acceptance criteria

- [x] `status`, `audit list`, `upgrade` with its check, plan and ledger, `maintenance`, the purge of an extension's data and `restore` act on the database the config names.
- [x] A command's own entry in the audit log is kept there.
- [x] No SQLite file is made in the folder of a site on Postgres.
- [x] A test refuses a database opened for a site without the dialect its config says.
