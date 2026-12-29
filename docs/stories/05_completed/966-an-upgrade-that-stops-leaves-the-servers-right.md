# 966 — An upgrade that stops leaves the servers right

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone upgrading a site on several servers, I want a failed or stopped upgrade to leave them serving what they can read, so that a problem isn’t made worse.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

- **A step fails after a breaking one has gone in:** older servers are told to serve again, on a database they misread, as what ran is noted only once every step is through (`upgradeRun` in `packages/cli/src/operations/commands.ts`). Today this takes an
  upgrade from before 0.110.0.
- **An upgrade killed while it waits for them** leaves them all on the holding page, though no step ran, with nothing saying that `crombolo upgrade` again is the cure.
- A server that starts while one is announced runs its jobs, and one slow to make its holding page or with its clock behind is taken for one that stopped (`upgrade-holding.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Once a breaking step is in, older servers hold until the upgrade is finished, whatever fails after it.
- [x] An announcement whose upgrade is no longer running, with no step in, is dropped by itself in minutes. Until then `crombolo health` and `status` say what to do.
- [x] Ctrl-C while it waits lets the servers go.
- [x] A server holding runs no jobs, and none is taken for stopped because its clock differs or its holding page is slow.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/upgrade-stopped.test.ts`): a site whose upgrade failed after its breaking step let the older server serve again, and so did a second `crombolo upgrade` with nothing left to run. An announcement whose upgrade was gone held for good, and `health` said nothing of it. The wait couldn't be stopped.
A server ten minutes behind was not waited for at all. An answer left from an earlier upgrade, by a clock that ran ahead, was taken for one to this. A server making its holding page wasn't seen meanwhile. One started during an upgrade ran jobs.

**The announcement** (`packages/data/src/holding.ts`) says which upgrade made it, what was ledgered then, and that the upgrade is still there. A contract ledgered since makes it stand (`holdingStands`), so nothing has to be written at the right moment by a process that may be killed. Older releases read the fields they know. What each release does is in
`docs/packaging-and-upgrades.md`, "A breaking change on several servers".

**The upgrade** (`packages/server/src/upgrade-holding.ts`): `stepAsideFirst` watches each server's row rather than its age, `keepAnnounced` moves the count on, `afterUpgrade` goes by the ledger, and `upgradeStanding` is what `status` and `health` say. `crombolo upgrade` answers Ctrl-C and SIGTERM while it waits.

**The servers** (`schema.ts`): the poll drops an announcement gone quiet, goes on being seen while the holding page is made, and answers each upgrade by name. The page has a minute, then the built-in one answers. `startJobs` asks before it starts any.

**Chosen:** three minutes, as the count moves every ten seconds and a busy database may delay some. Ctrl-C once the steps run ends the command as before: each step is a transaction, so what is in the ledger decides.
