# 1172 — Help for sites older than 0.116.0 goes

**Epic:** B — Packaging and upgrades · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** —

## Story

As a maintainer, I want the code that only a site older than 0.116.0 needs to be gone, so that each new migration and command has less beside it to keep working.

## Context

Item 1 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Some 180 steps bring a database up from 0.3.0, about 12,000 lines, and about 9,400 more on the command line convert old forms, routes and definitions. Beside them are a false approval request written so that a 0.110.0 server leaves a scheduled workspace alone, 21 stubs of moved commands, and branches of the remote protocol for older sites. Every new migration needs an undo by hand in each test that rewinds (five places).

Few faults came from this by number. The cost is in every story that adds a migration.

Overlaps `619`, which is for 1.0. What this story takes, `619` no longer lists.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## To decide

**The oldest release that upgrades straight.**

| | Means | For | Against |
|---|---|---|---|
| **0.116.0** | A site older than that upgrades to 0.118 first, then on | Takes the most out; every site known to be running is at 0.116.0 or later | Two upgrades for a site left alone for long |
| **0.102**, as `619` and `624` suggest | Sites from 0.102 on upgrade straight | One upgrade for more sites | Keeps the forms and routes converters, most of the 9,400 lines |

The maintainer chooses before the build.

## Plan

An outline. It is planned in full before it is built.

1. **Count first:** the steps, the converters, the stand-ins and the protocol's branches, each with the release that last needed it.
2. **In four parts,** each a commit that passes alone: the converters on the command line; the database steps, replaced by one step that makes the oldest supported release's database; the stand-ins and stubs; the protocol's branches.
3. **An older site is told** by `crombolo upgrade` and `upgrade check` which release to upgrade to first, before anything is changed. A site at the oldest supported release or later upgrades as today.
4. The tests that rewind a migration start from the one step, so a new migration is undone in one place.
5. The lived-in upgrade trial runs from the oldest supported release.

## Acceptance criteria

- [ ] A site at the oldest supported release upgrades straight to this one, tried by the lived-in trial on SQLite and Postgres.
- [ ] An older site is refused before anything is written, and told which release to upgrade to first, by `crombolo upgrade` and `crombolo upgrade check`, in words and with `-o json`.
- [ ] A database made new is the same, table for table, as one upgraded from the oldest supported release.
- [ ] A new migration needs its undo in one place in the tests, and `docs/development.md` says where.
- [ ] The lines taken out are counted here.
- [ ] `619` is brought up to date with what is left for it.
- [ ] No new command: `crombolo upgrade` says it. No operation added.
- [ ] Release notes, with what people would notice.
