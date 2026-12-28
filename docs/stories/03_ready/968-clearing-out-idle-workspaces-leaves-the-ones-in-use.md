# 968 — Clearing out idle workspaces leaves the ones in use

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone working in a workspace, I want an administrator’s clear-out to leave it alone, so that today’s work isn’t thrown away as idle.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A workspace’s last activity is taken from its own row and its newest page version (`pendingWorkspaces` in `packages/server/src/workspaces.ts`). Work on types, templates, code, the dictionary and settings counts for nothing, nor do moves, orders, binning, deletions and times. *Discard older than* then
discards it for good, and the list an administrator looks at first shows the same wrong date.

The clear-out also takes workspaces sent for approval, approved or in a release, which their own owner may not delete (`docs/workflows.md`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Last activity counts every kind of work a workspace can hold, in the list, the clear-out and the command line.
- [ ] The clear-out leaves one that is sent for approval, approved, in a release or scheduled, and says which it left and why.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
