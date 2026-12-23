# 765 — The old forms' tables are dropped

**Epic:** J — Forms · **Priority:** should · **Size:** S · **Release:** 0.110.0
**Depends on:** 752

## Story

As a site's owner, I want what the old forms left in the database gone, so that nothing is kept that
nothing uses.

## Context

Story `752` took the old forms out of 0.109.0 and left their tables for a release, empty of answers, so
that servers could be replaced one at a time (its decision 1).

A Library form is made an element after the migrations have run, by `content_type.form_key`
(`adoptLibraryForms`, from the schema's boot). A site that comes straight from 0.108.0, or one on 0.109.0
whose code has no type for its Library forms, would lose which form each showed if the column went first.

## Decisions

The maintainer's, 2026-12-23:

1. **A site whose old forms are not all converted is refused the upgrade.** Nothing is changed: what is
   left is named, with the way on, which is 0.109.0 and `crombolo upgrade check --fix`. Converting first
   and then dropping, and dropping with a release note, were offered and not chosen.

Settled before, in story `752`: `form_entry.library_key` stays, as entries from before are filtered by it.

## Acceptance criteria

- [x] A database that still has a Library form of before, or a handler run waiting or running, is refused by
      `crombolo upgrade` and at a start that would migrate, before any migration runs or a backup is taken:
      each is named, with what to do. `crombolo upgrade check` says the same.
- [x] A site straight from 0.108.0 with none of these is upgraded in one step.
- [x] A contract drops `form_handler_run`, `form_handler_secret` and `content_type.form_key`, naming the
      expands that added them; the release is declared `breaking`, and its notes say what that means on
      several servers.
- [x] The daily pass over `form_handler_run` goes, and `crombolo forms entries`.
- [x] It is undone in every test rewind.
- [x] Tests on SQLite and Postgres: each refusal, with the database as it was after it; a converted site; one
      with no forms. An upgrade from 0.108.0 end to end.
- [x] `docs/packaging-and-upgrades.md` and the release notes: a site with old forms goes through 0.109.0.

## Implementation

- **Migration 162** (`DropOldForms`, `packages/data/src/schema/forms-tables-dropped.ts`): a contract of 0.110.0
  naming `AddFormWorkflowRuns`, `AddFormWorkflowSecrets` and `AddFormLibrary`. `contracts` takes several names now,
  each held to the same rules. It also retires the types forms made for their Library forms, which nothing is of by
  then, and removes the "Forms" type folder where it held only those. It is statements alone, so `upgrade plan` shows it.
- **The refusal.** `Migration.refuses` says why a step cannot run. `migrate()` asks every pending step before the first
  runs and throws `UpgradeRefusedError`, so a development start, `--fix` and any other way in are all covered.
  `crombolo upgrade` asks before its backup and before it announces the contract, and `--force` does not pass it.
  `upgrade check` lists the same words. `oldFormsHeld` reads a database at any state, the queue's name of before
  0.93.0 (`form_workflow_run`) included.
- **Gone:** the pass over finished runs, `FormHandlerRunRepository`, `adoptLibraryForms` and what called it,
  `jobs drop` for a handler's run, and `crombolo forms entries`, which says what to use as story `752`'s do.

Taken as defaults:

- A start in production does not migrate, so it still says that an upgrade is waiting; `crombolo upgrade` says why not.
- `upgrade check --fix` on this release still converts `.form.ts` files, and a Library form in a content file. One in
  the database is refused, as only 0.109.0 turns those into elements.
- `form_entry.library_key` stays, as decided in `752`.
- `upgrade check -o json` has no `forms.library.forms`.

Left: 0.109.0's notes say that posts to `/crombolo/forms/<key>` are answered "until 0.110.0". No criterion here takes
that answer away, so it stays.

Tests: `tests/old-forms-dropped.test.ts`, on SQLite and Postgres: each refusal with every row of every table compared,
a start in development, 0.108.0 in one step, a converted site, the folder, and, by the command line on SQLite, the
refusal with no backup made. The rewinds (`undoFormsTablesDropped`) are in `tests/support/db.ts` and
`first-boot.integration.ts`.
