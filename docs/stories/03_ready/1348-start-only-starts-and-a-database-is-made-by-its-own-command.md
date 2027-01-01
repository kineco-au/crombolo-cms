# 1348 — Start only starts, and a database is made by its own command

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1278

## Story

As someone who runs a site, I want `crombolo start` only to start it, and a new site's database to be made when I ask for it, so that a wrong address or a wrong folder is told to me and doesn't become a new, empty site.

## Context

`crombolo start` makes the database where there is none, and then serves the site. With a mistyped `DATABASE_URL`, a volume that wasn't mounted or the wrong folder it makes an empty site without a word, and visitors get that one.

The maintainer on 2027-01-01: "Separate out the db setup command … So start only starts". Of three ways for hosted sites they chose that only the new command makes a database: `start` has no flag and no setting for it. `crombolo init` is the command that makes a new site's files, and runs before the site's packages are installed, so it can't make the database.

In 0.118.0 `start` still makes it, and a command on a site with none says so (`1278`).

## Plan

1. **`crombolo database create`** makes the database of the site in this folder: its tables, its languages and types, its first administrator, and a new site's own content, which is all that a first start does today before it serves. On a site that has one it changes nothing, says so and ends with 0, so that a deploy script can run it each time. It never upgrades: a site waiting for an upgrade is told `crombolo upgrade`, as now.
2. **`crombolo start` on a site with none** stops before it listens: *This site has no database yet. Create it with `crombolo database create`.* Every command that asks the site says the same. It names where it looked, with no password in it.
3. **On your own computer** the steps stay `init`, `install`, `start`: `crombolo install` makes the database last. It doesn't with `--production`, nor where an image is built, as no database can be reached there.
4. **What makes a new site in one go** makes its database itself: `start --from`, `restore`, and a whole-site import into an empty folder.
5. **Hosted sites** run `crombolo database create` before the first `start`. The release notes and the guides to hosting say so first under *Upgrading*, with the line for a container, a platform's release step and systemd. People who host Crombolo are asked before it is built, and told before it is released. The release notes of 0.118.0 say that it is coming; `crombolo upgrade check` doesn't, as sites that have a database aren't affected (the maintainer, 2027-01-01).

## To be settled as it is planned

- **Postgres:** whether the command makes only what is in the database, as `start` does today, or the database itself too where the user may.
- **Two servers' deploy steps at once** on one empty database: one makes it, the other waits and finds it made.
- **`crombolo upgrade` on an empty database:** refuses, makes it or does nothing, and says which.
- **The name:** `database create` may read as making the database itself. It has to work where the database is there with no tables and its user may not create databases.
- **A program that calls `createServer` or `createWorker` itself,** as `server.ts` and hosts do from `@crombolo/crombolo/host`: whether they refuse too. If they do, making the database is a call there as well, for their own process and for tests.
- **An in-memory database,** which is empty at each start: it is made by the start, as nobody could make it before.
- **Where the first administrator's password is said,** in development and in production (`CROMBOLO_SETUP_CODE`).
- **A `web` or `worker` server** started first on an empty database: the words it has today, or these.

## Acceptance criteria

- [ ] On a folder with no database, and on an empty Postgres database, `crombolo start` ends with an error and the two sentences, and makes nothing.
- [ ] `crombolo database create` makes it, and `crombolo start` then serves the site with the same content, languages, types and administrator as a first start gave before.
- [ ] Run again, it changes nothing and ends with 0. On a site waiting for an upgrade it changes nothing and names `crombolo upgrade`.
- [ ] Stopped at any point, it is run again and finishes, on both databases: a database half made isn't taken for one that is there.
- [ ] Run by several containers at once on one empty database, it makes it once, and each ends with 0.
- [ ] A start refused for it has a code of its own beside the words, for `-o json` and for a program, and no port was opened.
- [ ] The first administrator from `CROMBOLO_ADMIN_LOGIN` and `CROMBOLO_ADMIN_PASSWORD`, types from a schema store as well as a folder, extensions' tables and the role for the site's own tables are made as a first start made them.
- [ ] `init`, `install`, `start` on an empty folder gives a site that serves. `install --production` and an image's build make no database.
- [ ] `start --from`, `restore` and a whole-site import into an empty folder work as before.
- [ ] A site that has a database starts as before, with nothing new to do at the upgrade.
- [ ] The container image, its compose files, the templates, `smoke` runs and the lived-in and beside trials of a release use the new step.
- [ ] `docs/operations.md`, `docs/configuration.md`, the README, the getting-started walkthroughs in both languages and the release notes say it.
- [ ] `crombolo database create` has `-o json` and its tests. It isn't in the pairs of operations of `938`, as no site is there yet to do another with.
- [ ] Tested on SQLite and Postgres.
