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

- [x] A test shows each fault first, committed failing.
- [x] Last activity counts every kind of work a workspace can hold, in the list, the clear-out and the command line.
- [x] The clear-out leaves one that is sent for approval, approved, in a release or scheduled, and says which it left and why.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** All as read (`tests/workspace-idle.test.ts`). A page or type moved, sorted, binned, deleted, taken down, given a time or a rule, or a file, word or language, left the list saying 40 days. For a page saved
the list was right, but `updatedAt`, which the workspace lists and the command line show as the last time it was written, was not.

**Dating it.** `workedIn` (`packages/data/src/repositories/workspace-activity.ts`) sets the workspace's `updated_at` after the write has committed, to the minute, so a refused or rehearsed write dates nothing and a run of saves writes once. It is
called where every such write already passes: the tree lock of `DocumentRepository`, a rule set, a file's `write` and `rebase`, and a change dropped. What only follows Main (`follow`, `reword`) isn't work.

**Before the upgrade:** files, rules and take-downs have no date. A server notes once when it began to date work, and a workspace older than that holding any of these counts as worked in until then. The other way was to discard work done the day before the upgrade.

**The clear-out** reads each workspace again before it is discarded, so one someone came back to meanwhile is left. It leaves one whose types are used elsewhere as before, and now says so.

**The command line** has no command for the clear-out or its list, and none was added. `docs/changes.md` said it had.
- **What it costs:** each set of pages saved in a workspace sends two queries more, however many pages are in it. Staging 300 edited pages sent 209 and now sends 217, so the limit in `tests/large-change-sets.test.ts` is 100 where it was 90.
