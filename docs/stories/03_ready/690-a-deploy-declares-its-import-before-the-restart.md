# 690 — A deploy declares its import before the restart

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 685

## Story

As a host that places a site's new files, restarts onto them, then imports the content that needs
them, I want the files the restart finds recorded in that import's change, so that reporting it
served covers them, as story `685` does when the import comes first.

## Context

Reported 2026-12-20 by the integration that reported `685`. Story `685` marks an import's run
pending, so the next start-up files what it finds into that run. A host whose deploy runs:

1. place the new site files (the schema may be placed early);
2. restart the servers onto the new code;
3. once they serve, import the bundle with the content (which uses the new types and templates);

restarts before any run exists, so the boot sync still records the files as "Changed outside the
back office", and pages of those types wait for a change the host never reports.

## Decision to make before starting

1. **The deploy declares the run first** (recommended, the reporter's suggestion): a step before the
   restart, `crombolo changes expect <bundle>` (and the same on the remote protocol), records a
   pending run named by the bundle's id; the boot sync files what it finds into it, and the import
   of that bundle fills the same run and its change. An expected run never imported stays pending
   until the next import or until cancelled (`--cancel`), and `crombolo changes list` shows it.
2. **The import adopts what came just before it:** at import, an "outside" change recorded since the
   last import, by a start-up, whose files are all site code, is folded into the import's change.
   No host step, but it guesses, and would also fold in a genuine outside edit made then.

## Acceptance criteria

- [ ] The report's order reproduced in a test on both databases: files placed, the step of the
      decision, restart, import, the import's change reported served, a page of a changed type
      published, and its `Change.Needs` empty and never naming "Changed outside the back office".
- [ ] `685`'s order (import, then restart) still works; an outside edit with nothing expected is
      still `outside` and held back.
- [ ] The command, its remote route and its CLI coverage, per the decision; `docs/changes.md`,
      `docs/remote-protocol.md`; release notes.
