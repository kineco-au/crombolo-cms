# 1009 — A value for one environment stays in its workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 989

## Story

As an editor working in a workspace, I want a field’s value for one environment to be saved there, so that Main isn’t changed before the workspace is published.

## Context

Found while `974` was built, 2026-12-29, by reading. Reproduced (see Implementation).

The values a field has for each environment are read and written at `environment-values` (`packages/server/src/environment-values-api.ts`), which doesn’t look at the workspace the person has open. One set there is saved to Main, the others are shown as Main has them, and only Main’s type is asked whether the field varies by environment. `989` changes who may use the same routes, so this follows it.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Read and set with a workspace open, each value is the workspace’s own, and Main is as it was until the workspace is published.
- [x] The type asked is the workspace’s where it has its own copy.
- [x] A workspace the person may not use is refused as everywhere else.
- [x] Such a value is in what the workspace says it changes, is published and undone with it, and clashes with one Main has been given since as any other field does.
- [x] No other route of the back office that reads or writes a page ignores the workspace: a test goes through them, so a new one is covered or fails it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**Shown first** in `tests/environment-values.test.ts`: with a workspace open, the values read were Main's, one set was saved to Main's page, a field that varies only in the workspace's copy of the type was
refused, and a workspace somebody may not use was not refused, as nothing looked at it.

**The walk** (`tests/pages-in-a-workspace.test.ts`) asks every back-office route of `989`'s list that takes a page for one only the workspace has. Beside the values it found three that ignored the workspace: the
preview in search results and when shared, a File's details and body, and the check of a page before it is saved, which answered *not found* for a page made there and used Main's type for the rest. All are fixed, and the ancestors of a
picked page with them. Each other route that is Main's is listed with why. Search, pages found by their facts and the list view are the known gaps `docs/workspaces.md` already has.

- **The routes** go through `inWorkspaceNamed` in `server.ts`, as the History tab does: the same refusals for a workspace that isn't there, isn't theirs, is published, or waits for approval.
- **A type is followed first** (`workspaceSchema.follow`), so one the workspace hasn't changed is read as Main has it now. The contract's operations did that already.
- **A File's link** carries `?workspace=`, as a link sends no header.
- **What the workspace says it changes, its publish, undo and conflicts** already told each environment's value apart: nothing to change, now covered.
- **No migration and no new command:** `content update --workspace --set title@production=…` was right.
