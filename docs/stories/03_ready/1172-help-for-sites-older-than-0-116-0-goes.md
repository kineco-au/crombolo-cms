# 1172 — Help for sites older than 0.116.0 goes

**Epic:** B — Packaging and upgrades · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** —

## Story

As a maintainer, I want the code that only a site older than 0.116.0 needs to be gone, so that each new migration and command has less beside it to keep working.

## Context

Item 1 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Few faults came from this by number. The cost is in every story that adds a migration. It overlaps `619`, which is for 1.0. What this story takes, `619` no longer lists.

**Checked against the code,** 2026-12-31, read and counted, not run.

| Help | Where | How much |
|---|---|---|
| Steps that bring a database up from 0.3.0 | `packages/data/src/schema` | 187 steps, 180 of them up to 0.116.0. 11,456 lines |
| Converters of old forms, routes, workspaces and definitions | `packages/cli/src/support/upgrade-*`, `upgrade-forms/`, `upgrade-routes/`, `names-before.ts`, `legacy-definitions.ts`, and `crombolo upgrade definitions` | About 9,200 lines |
| Readers of old folders | `forms-before.ts`, `routes-before.ts`, `actions-before.ts`, `old-layout.ts`, `renamed-names.ts` (`hashBeforeTables`) | Not counted |
| The false approval request that keeps a 0.110.0 server off a scheduled workspace | `standIn` and the column `stands_in`: `workspace-go-live.ts`, `workspace-releases.ts`, `approvals.ts`, `workspace-requests.ts` | Four files |
| Stubs of moved commands | `RENAMED` and `RETIRED` in `packages/cli/src/classify.ts` | 21, by the proposal |
| A server beside one older than 0.116.0 | `besideOlder` in `kept-texts.ts` | One file |
| Undoing a migration in the tests | `tests/support/db.ts` (1,437 lines); 58 test files name an undo | |

**What the first version of this doc had wrong**

- **Not all that says “before 0.114” can go.** A site that came up through each release still holds changes recorded by 0.111.0 to 0.115.0, and changes are kept for good. Their readers in `change-transfer.ts`, `change-bundle.ts` and `served-schema.ts` stay, unless only a live older site could send what they read.
- **An older database is told the wrong thing, once its steps are gone.** `UpgradeStateError` (`packages/data/src/migrations.ts`) says *It was upgraded by a newer version*. The names of the old states must stay, with the release of each, so that the site can be told where to go.

## What it waits for

Nothing in the code, but **0.118.0 must be released first**: it is the release older sites go by, so it must exist and stay on npm.

It is best built first in 0.119.0, since each migration added before it is one more to undo by hand in the tests. Step 1 counts again, on 0.118.0 as released.

## To decide

**1. The oldest release that upgrades straight.**

| | Means for a site | For | Against |
|---|---|---|---|
| **A, 0.116.0** (recommended) | One older than that upgrades to 0.118 first, then on | Takes the most out. By the proposal, every site known to be running is at 0.116.0 or later | Two upgrades for a site left alone for long |
| **B, 0.102,** as `619` and `624` suggest | Sites from 0.102 on upgrade straight | One upgrade for more sites | Keeps the converters, most of the 9,200 lines |

**2. What a site older than 0.116.0 meets when it sends something, or is sent something,** by `push`, `pull`, a change file or a package.

| | Means for a person | For | Against |
|---|---|---|---|
| **A, files are read by their format, and live talk is refused in words** (recommended) | A package or change file whose format is still read is taken, whoever wrote it. A command to a site below 0.116.0 says *This site needs crombolo 0.116.0 or later. Upgrade it first.* | Old files stay of use. The commands lose their branches | A site not yet upgraded can't be pushed to from a new folder |
| **B, both are refused** | An old package can't be imported without going by 0.118 | Takes a little more out | People keep packages for years |
| **C, both work, as now** | Nothing changes | Nobody is stopped | The protocol's branches stay, and each new command has to mind them |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What a site older than 0.116.0 meets**

| | It is told |
|---|---|
| `crombolo upgrade` or `upgrade check` on a database older than that | *This site is on crombolo 0.109.0. Upgrade it to 0.118.0 first, then to this release.* Nothing is written |
| The site is started on this release | The same, and it doesn't start |
| A folder in an old layout | The same, naming what was found |
| A backup made by an older release is restored | The same. The restore is refused before it begins |

**The way up:** install 0.118.x, run `crombolo upgrade` and start it once, then upgrade to this release. The upgrade notes say it with the commands.

Each step is a commit that passes alone.

1. **Count first,** on 0.118.0 as released: the steps, the converters, the stand-ins and the protocol's branches, each with the release that last needed it. `upgrade-workspaces.ts` and `upgrade-skips.ts` are looked at one by one, as they may still be needed. Correct this doc.
2. **The refusal, before anything goes.** `states-before.ts` has each old state with its release. `whereToGo(state)`, pure, answers: known, too old and by which release, or ahead. `pendingMigrations` throws a new `TooOldError`, and `classify.ts` gives it a code of its own. Tried with a database at 0.115.0 and one at 0.3.0.
3. **One step makes 0.116.0's database.** It is written out from a database migrated the old way, for each dialect, and a test compares the two table for table, with columns, keys, indexes and first rows, **while the old steps are still there**. This is the riskiest step. Then the 180 go. It is for a new database only: one at 0.116.0 or later never runs it.
4. **The tests' rewinds** start from that step, and the undo of a new migration is written in one place, `tests/support/db.ts`. `docs/development.md` says where.
5. **The converters** go, with `upgrade definitions` and the readers of old folders. An old folder is refused as above.
6. **The stand-in request.** `standIn` goes, with the rows it wrote: a database at 0.116.0 may still have some, so a step removes them. The column `stands_in` stays until `619`, as a 0.118.0 server beside reads it.
7. **The 21 stubs.** Each command moved before 0.116.0 is unknown from now on, with the usual *Did you mean*. `619` takes the later ones.
8. **The protocol's branches** for sites below 0.116.0, by the capabilities each release brought (`1169` has the same list).
9. **The lived-in trial** (`docs/packaging-and-upgrades.md`) starts from the last two releases today. It gains the oldest supported one, 0.116.0.

**What may break.** A site between the two: at 0.116.0 with a workspace, a form or a folder that only `upgrade definitions` converts. Step 1 looks for what such a site can still hold, and `crombolo upgrade check` in 0.118.x must already name it. **If it doesn't, that has to be in 0.118.x,** so it is looked at before 0.118.0 is released, if there is time.

**Notice.** It is before v1, so nothing has to be announced a release ahead. It is kinder if 0.118.0's release notes say that it is the way up for older sites.

## Acceptance criteria

- [ ] A site at 0.116.0 upgrades straight to this one, tried by the lived-in trial on SQLite and Postgres.
- [ ] An older site is refused before anything is written, and told to upgrade to 0.118.0 first, by `crombolo upgrade`, `upgrade check`, a start and a restore, in words and with a code in `-o json`.
- [ ] A site at 0.115.0 goes by 0.118.0 to this release, tried once whole on each database.
- [ ] A new database is the same, table for table, as one upgraded from 0.116.0, on both databases.
- [ ] A change recorded by 0.111.0 to 0.115.0 is still shown, exported and undone as before.
- [ ] A package and a change file of an old format that is still read are taken. A command to a site below 0.116.0 is refused in words.
- [ ] A new migration needs its undo in one place in the tests, and `docs/development.md` says where. The migration that clears the stand-ins is undone there.
- [ ] The lines taken out are counted here.
- [ ] `619` is brought up to date with what is left for it.
- [ ] No new command: `crombolo upgrade` says it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/packaging-and-upgrades.md`, the release notes and the upgrade notes give the way up.

## Design

None.

## Size

More than L. It is better as three stories, each of use alone:

1. **The database starts at 0.116.0** (steps 1 to 4 and 9), L. It has nearly all the gain for later stories.
2. **The converters of old folders go** (step 5), M.
3. **The stand-ins, stubs and protocol branches go** (steps 6 to 8), M.
