# 1068 — An upgrade refused at its last step says so

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1062

## Story

As a developer, I want an upgrade that didn't go through to say that, so that I don't start a site believing its types are the new ones.

## Context

Read in the code while `1062` was built, 2026-12-29. Not tried.

`crombolo upgrade` checks everything first and then takes the files in. What the check let through can still be refused as they are taken in: by something the check doesn't look at, or by what was saved between the two. `runUpgrade` (`packages/schema/src/upgrade.ts`) doesn't ask how that ended. It records the upgrade in the list of those made and answers that the site was upgraded, with the refusal only in the line about the schema.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Tried first: files refused as they are taken in, after a check that passed.
- [ ] The upgrade answers that it was refused, with the reason, from the command (with the exit code of a refusal), at start and where the back office asks for one. It isn't recorded as made.
- [ ] What the framework's own steps had done by then is still said, and running it again once the cause is gone goes through.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938, and no command is needed.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
