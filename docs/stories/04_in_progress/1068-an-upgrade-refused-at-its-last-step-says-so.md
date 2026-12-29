# 1068 — An upgrade refused at its last step says so

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1062

## Story

As a developer, I want an upgrade that didn't go through to say that, so that I don't start a site believing its types are the new ones.

## Context

Read in the code while `1062` was built, 2026-12-29. Not tried.

`crombolo upgrade` checks everything first and then takes the files in. What the check let through can still be refused as they are taken in: by something the check doesn't look at, or by what was saved between the two. `runUpgrade` (`packages/schema/src/upgrade.ts`) doesn't ask how that ended. It records the upgrade in the list of those made and answers that the site was upgraded, with the refusal only in the line about the schema.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/upgrade-refused-late.test.ts`.
- [x] Tried first: files refused as they are taken in, after a check that passed. Below.
- [x] The upgrade answers that it was refused, with the reason, from the command (with the exit code of a refusal), at start and where the back office asks for one. It isn't recorded as made. Only the command makes one: a start, *Settings* and an import of types take the files in by themselves, and each refused already.
- [x] What the framework's own steps had done by then is still said, and running it again once the cause is gone goes through.
- [x] No operation is added, so nothing joins the pairs and sequences of 938, and no command is needed.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

2026-12-30, with a member type the files no longer have, one of its fields kept from whoever asks. The check has no word on that.

- `runUpgrade` answered `upgraded`, and the upgrade was in the list of those made, though the site had its old types.
- `crombolo upgrade` printed `schema   refused +`, with no reason, and exited 0.

## Implementation

`runUpgrade` (`packages/schema/src/upgrade.ts`) asks how taking the files in ended. A refusal is a blocking finding (`sync-refused`, as the check has), it is what the upgrade answers with, and nothing goes in the ledger. `crombolo upgrade` says the steps applied, then ends as a refusal.

- **What was saved between the check and the last step** could be another cause. The upgrade held the items but not the types. It now holds the types from before the check, in the order `1069` sets down.
- **Every caller.** `upgradeRun`, behind the command, is the only one of `runUpgrade`. A start (`bootSchema`) throws `SchemaBootError`, and `importSchema` hands the refusal to whoever asked. `upgrade check --fix` leaves what is removed to the upgrade, so it isn't refused for it, and says how taking the files in ended (`sync`).
