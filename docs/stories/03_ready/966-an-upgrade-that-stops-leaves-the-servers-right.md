# 966 — An upgrade that stops leaves the servers right

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone upgrading a site on several servers, I want a failed or stopped upgrade to leave them serving what they can read, so that a problem isn’t made worse.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **A step fails after a breaking one has gone in:** older servers are told to serve again, on a database they misread, as what ran is noted only once every step is through (`upgradeRun` in `packages/cli/src/operations/commands.ts`). Today this takes an
  upgrade from before 0.110.0.
- **An upgrade killed while it waits for them** leaves them all on the holding page, though no step ran, with nothing saying that `crombolo upgrade` again is the cure.
- A server that starts while one is announced runs its jobs, and one slow to make its holding page or with its clock behind is taken for one that stopped (`upgrade-holding.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Once a breaking step is in, older servers hold until the upgrade is finished, whatever fails after it.
- [ ] An announcement whose upgrade is no longer running, with no step in, is dropped by itself in minutes. Until then `crombolo health` and `status` say what to do.
- [ ] Ctrl-C while it waits lets the servers go.
- [ ] A server holding runs no jobs, and none is taken for stopped because its clock differs or its holding page is slow.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
