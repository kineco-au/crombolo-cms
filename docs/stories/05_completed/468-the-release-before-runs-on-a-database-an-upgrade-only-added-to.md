# 468 — The release before runs on a database an upgrade only added to

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As a host that rolls a release back after its upgrade has run, I want the release before it to
start on the upgraded database when every step since only added, so that rolling back does not
also mean restoring a backup and losing what was written since.

## Context

`docs/packaging-and-upgrades.md` promises that within a major every migration is an expand,
"so the previous version always boots against the upgraded database, which is what makes
rolling back a release possible." Boot does not keep it: `pendingMigrations` throws
`UpgradeStateError` whenever the database's state is not in the code's plan, so the release
before refuses any database its successor migrated, expand or not. Nodes of the old release
that were already running keep serving (`contractsLedgeredAfter` only stops them for a
contract); one that restarts, or a rollback that starts them again, does not come up.

The ledger already says enough to decide: each step's `kind`, `from_state` and `to_state`. A
database ahead of the code by a chain of ledgered expands, from the code's final state to the
database's, is one the code can run on. One ahead by a contract, or by steps the ledger does
not link back to the code's state (stamped, or edited by hand), is still refused.

## Acceptance criteria

- [x] **`expandsAhead(db, plan)`** names the steps a database is ahead of a plan by, when the
      ledger links them one after another from the plan's final state to the database's and
      every one is an expand; undefined when it is not ahead, a contract is among them, or the
      ledger does not link the two states.
- [x] **Boot** (`bootstrapDatabase`, `attachDatabase`) runs on a database ahead by expands
      alone, saying so in a warning that names the steps; it neither migrates nor seeds it.
      Ahead by a contract, or by steps the ledger does not account for, it is refused by name
      as today.
- [x] **`crombolo upgrade` and `pendingMigrations`** are unchanged: the older release still
      says the database is newer, rather than upgrading it.
- [x] **Tests** on both dialects: ahead by expands, by a contract, and stamped with no ledger;
      a production boot and a read-only node's attach on each. `docs/packaging-and-upgrades.md`
      says what the release before runs on.
- [x] **The back office's database health check** says so as a Warning naming the steps,
      rather than failing on the state it cannot place; ahead by a contract, or unlinked, it
      is an Error as today.
- [x] **`crombolo status`** reports the steps (`framework.ahead` in its JSON) as a note, not a
      problem, so a rolled-back site still reads as healthy.

The site's own tables and a bundle's chains (`pendingTablesSteps`) are outside this: one ahead
of the code is still refused, naming its owner. A bundle rolls back with its own release.

## Decisions

- **2026-11-30:** a node running on a database ahead by expands says so as a **Warning** in the
  back office's health check, naming the steps and the release to upgrade to, and as a note in
  `crombolo status`. A rollback is a supported state, so nothing reads it as broken, but it is
  not hidden either.

## Plan

Most of the boot half was found staged in the main checkout, written outside the session that
planned this: `expandsAhead` (`packages/data/src/migrations.ts`) with a test of expands, a
contract and a stamped database; `pendingAtBoot` (`packages/server/src/database.ts`), used by
`bootstrapDatabase` and `attachDatabase`, which warns, and returns without migrating or seeding;
a boot test ahead by an expand and by a contract; and `docs/packaging-and-upgrades.md`. It is
carried over, reviewed, and finished here:

1. **The health check** (`packages/server/src/adapters/health.ts`, `migrations()`). When
   `pendingMigrations` throws `UpgradeStateError`, ask `expandsAhead`: steps come back as a
   Warning, "The database is ahead of Crombolo <version> by <steps>, which only add: this
   release runs on it as it is. Upgrade to the release that added them."; otherwise the Error
   it gives today.
2. **`crombolo status`** (`packages/server/src/status.ts`, `packages/cli/src/commands/status.ts`).
   `framework.ahead: string[]` beside `framework.pending`, filled the same way; printed as a
   note line, not added to `problems`. The CLI spec regenerated for the new output field.
3. **Tests**, on both dialects:
   - boot and attach of a database stamped with no ledger are refused (`UpgradeStateError`),
     beside the expand and contract cases already staged;
   - `pendingMigrations` still throws on a database ahead by expands, so `crombolo upgrade` on
     the older release still refuses;
   - the health check's Warning and its Error, and `status`'s `framework.ahead` with no
     problem added.
4. **Docs.** `docs/packaging-and-upgrades.md` (staged) gains a line on the health check and
   `status`; `docs/diagnostics.md` names the Warning; release notes under Unreleased, a feature
   bullet and an upgrade note that rolling back within a major no longer needs a restore when
   the newer release only added.

No migration. The unit suite on SQLite locally; Postgres runs in CI on the push to main, and
the boot test runs on both there.

## Built

- **`expandsAhead(db, plan)`** (`packages/data/src/migrations.ts`) follows the ledger's rows for
  the plan's chain, by `from_state`, from the plan's final state to the database's: the steps'
  names when every one is an expand; undefined when the database is not ahead, a contract is
  on the way, or a state has no row leading on (stamped, or edited by hand). It stops after as
  many steps as the ledger holds, so a cycle ends.
- **`frameworkStanding(db)`** (`packages/server/src/database.ts`) is where the database stands
  against this release: `{ pending, ahead }`, throwing `UpgradeStateError` as
  `pendingMigrations` does when it is ahead otherwise. Boot (`bootstrapDatabase`,
  `attachDatabase`, through `pendingAtBoot`) warns with the steps' names and runs on it;
  `bootstrapDatabase` returns before `installDatabase`, so it neither migrates nor seeds.
  `pendingMigrations`, and so `crombolo upgrade` and `crombolo check`, are unchanged.
- **The database health check** (`adapters/health.ts`) is a Warning: "The database is ahead of
  Crombolo <version> by <steps>, which only add: this release runs on it as it is. Upgrade to
  the release that added them." Ahead by a contract it is the Error it was.
- **`crombolo status`**: `framework.ahead` beside `framework.pending` (`status.ts`), printed on
  the framework line as a note, never one of its problems.
- **Docs.** `docs/packaging-and-upgrades.md` says what the release before runs on, and what is
  still refused; `docs/diagnostics.md` names the Warning; the release notes carry the feature
  and an upgrade note.
- **Tests**, on SQLite and Postgres: `expandsAhead` ahead by two expands, by a contract, and
  stamped (`migrations.test.ts`); a production boot and a read-only attach on a database ahead
  by an expand, then refused ahead by a contract and stamped at a state no ledger row leads
  to, with `pendingMigrations` still refusing and, on SQLite, `siteStatus` reporting
  `framework.ahead` with no problem; the health check's Warning and its Error
  (`health-checks.test.ts`).

The boot half was found staged in the main checkout, written outside the session that planned
this, and carried over: `expandsAhead` and its test, `pendingAtBoot`, the boot test's expand
and contract cases, and the upgrades doc. Added here: `frameworkStanding`, the health check and
`status`, the stamped and `pendingMigrations` cases, and the docs and notes.
