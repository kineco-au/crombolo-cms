# 670 — The workspace of one's own is removed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 669

## Story

As someone learning the back office, I want one way of working, in Main until a change needs a
workspace, so that I am not in a workspace I never opened.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Story `397` let a site set `CROMBOLO_WORKSPACES_REQUIRED`: nobody edits Main, and each person has
an unnamed workspace of their own whose Publish merges one page. Story `669` replaces what it was
for. Superseded 2026-12-19; a breaking change.

**Decided 2026-12-19:** a migrated workspace is named "<Name>'s changes, <date>", the date of the upgrade, e.g. "Priya Nair's changes, 19 Dec 2026".

## Acceptance criteria

- [ ] `CROMBOLO_WORKSPACES_REQUIRED` and its config key are gone; a site that still sets it starts,
      and `crombolo upgrade check` names the setting to remove.
- [ ] A migration makes each person's own workspace that holds changes a named workspace of
      theirs, named for them and the date, and removes the empty ones; undone in every test rewind,
      on both databases.
- [ ] `own-workspace.js`, the one-page publish and every branch on an own workspace are removed,
      in the server, the plugin and the command line.
- [ ] Comments written in an own workspace, which were Main's, stay Main's.
- [ ] `crombolo workspace list` shows the workspaces the migration named.
- [ ] Tests: the migration's before and after; nothing refuses an edit to Main for want of the
      setting.
- [ ] `docs/workspaces.md`, `docs/configuration.md`, `docs/comments.md`; release notes, under
      breaking changes, with the upgrade note.
