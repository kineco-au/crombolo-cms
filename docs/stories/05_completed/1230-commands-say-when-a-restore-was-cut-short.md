# 1230 — Commands say when a restore was cut short

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1144

## Story

As someone who runs a site, I want every command to say that a restore was cut short, as starting the site does, so that I don't trust what a half-restored site shows me, or change it and lose the change.

## Context

Found 2026-12-31 by the random stops, while `1097` was built. 0.117.0 has the same code.

A restore keeps a note, `backups/.restoring.json`, until it is done. Only a full start of the site reads it (`createCore`, in `core.ts`). A command that opens the database itself doesn't, so after a restore that was stopped partway:

- `content show` answers from a site that is part one and part the other, and says nothing of it;
- the next `content update` needs a full start, and is refused with what to run.

**Which open it themselves.** About 60 places in the command line, most through `bootstrapDatabase`, and some through `connect`. By their code, these write among them:

- a password reset (`admin reset-password`, and those of users and members), and users, members and their imports
- addresses (`domains`), access tokens, trusted keys, and a sign-in renewed at the command line
- a type saved in Main, an import and its undo, the seed, media imports, and an extension's tables removed
- background jobs and events tried again or dropped; the caches and search indexes made again

**What becomes of such a write.** Running the restore again, or restoring the backup it took first, replaces the database whole. The write is then gone from the site. The second restore backs up what is there first, listed as “partly restored”, so the write is in that backup, unless the file is too damaged to read. Tried since, on both databases: a page in a workspace, a pause and a file saved between the two are gone from the site and all in that backup.

## Plan

1. A test that fails: a restore killed at each of its steps, then a command that reads and one that writes, on both databases. It also says what becomes of the write when the restore is run again.
2. One place that reads the note, for whatever opens the site's database from the command line.
3. The commands that have to go on working: `restore`, `backup` and its list, `health` and `status`.

**Decided by the maintainer, 2026-12-31: A.** A command that only reads is refused too, with the same words as a start. Those that write are refused either way. The choice was:

- **A. It is refused too,** with the same words as a start. Recommended. The database and the files may be of two different sites, so an answer can be wrong; a script doesn't see a warning; and nothing has to say of each command whether it writes, which some do only at times, such as a sign-in renewed.
- **B. It answers, with a warning** on the error output. Someone can look at what is there before choosing which backup to put back. Each command has to be marked as reading or writing, and a new one marked wrongly writes to a half-restored site.

No operation is added.

## Acceptance criteria

- [x] After a restore stopped at any of its steps, no command writes to the site, and each says what to run. *(`tests/commands-partly-restored.test.ts`, at each of the four steps: five that write, and seven that read. Every row and file is the same afterwards. The others go through the same door)*
- [x] A command that only reads is refused too, with the same words as a start. *(the same test)*
- [x] `crombolo restore`, of the same backup or of the one it took first, finishes as it does now. `backup`, `health` and `status` work and say that a restore was cut short. *(the same test; also with a SQLite file nothing can be read from, and where the site asks for a sign-in, which is still asked for)*
- [x] A command that reads a hosted site with `--profile` is not affected. *(by its code, not a test: it doesn't load this site's config, and `finally` doesn't refuse one that changed a hosted site)*
- [x] `bun run test:stops` finds nothing of it on Postgres in five minutes. *(394 stops from seed 519331080 find nothing at all, and 781 on SQLite from seed 447575185. Before, five minutes on Postgres had eight finds, all of this)*
- [x] The tests fail before the change, on SQLite and Postgres; `docs/operations.md` and the release notes have it. *(all three that a database has a case for)*

## Implementation

- **One door.** `siteConfigAt` (`packages/cli/src/support/site.ts`) loads the site's config for every command, and refuses with `restoreInTheWay` of `1144`. It comes before the sign-in is looked at and before a file is written; many ways of opening the database take a failure to mean that there is none. A new command is refused unless it says `static partlyRestored = true`. `upgrade check` loads the config in its own way and asks for itself. A test holds both lists.
- **Asked once for each command,** as on Postgres it opens a connection. Where the database can't be reached, which many commands go without, the note beside the backups is read alone.
- **`health` and `status` write nothing.** `health` opens the database read only, and doesn't bring it up to date. A sign-in isn't renewed, nor a token's use noted. On a site that is `open`, a sign-in that has ended is passed over; one that asks for a sign-in refuses it, with what to run.
- **`health` names the restore alone** under “Work cut short”, as whatever else was stopped is of a site the restore replaces.
- **`backup` never deletes** the two backups the stopped restore names.
