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

- [x] `CROMBOLO_WORKSPACES_REQUIRED` and its config key are gone; a site that still sets it starts,
      and `crombolo upgrade check` names the setting to remove.
- [x] A migration makes each person's own workspace that holds changes a named workspace of
      theirs, named for them and the date, and removes the empty ones; undone in every test rewind,
      on both databases.
- [x] `own-workspace.js`, the one-page publish and every branch on an own workspace are removed,
      in the server, the plugin and the command line.
- [x] Comments written in an own workspace, which were Main's, stay Main's.
- [x] `crombolo workspace list` shows the workspaces the migration named.
- [x] Tests: the migration's before and after; nothing refuses an edit to Main for want of the
      setting.
- [x] `docs/workspaces.md`, `docs/configuration.md`, `docs/comments.md`; release notes, under
      breaking changes, with the upgrade note.

## Implementation notes

- **Setting:** `workspacesRequired` and `CROMBOLO_WORKSPACES_REQUIRED` left `config.ts` and
  `settings.ts`. `retiredSettings(config)` (`@crombolo/server`) lists either one a site still
  sets; the server logs "<name> is no longer read: remove it." at start-up, and `crombolo
  upgrade check` says `setting  <name> is no longer read: remove it` (JSON `retiredSettings`).
- **Migration 147** `NameOwnWorkspaces` (`packages/data/src/schema/own-workspaces-named.ts`,
  expand, release 0.106.0): each `personal` workspace holding a page, media or Library item, a
  pending trash or schedule, a translation job, an approval request, or a file changed from its
  copy becomes "<Name>'s changes, <date>" (`ownWorkspaceName`, UTC date, the owner's account
  name, else the old "Changes by X" name), `personal` cleared; an empty one is removed with its
  rows and schema. Comment threads are never touched: those written there carry no workspace.
  Undone in the test rewinds (`OWN_WORKSPACES_NAMED_REWIND`, `undoOwnWorkspacesNamed`, the
  first-boot integration rewind) by forgetting the step.
- **Removed:** `own-workspace.js`, `workspace-shared-guard.js`, `OWN_WORKSPACE`/`OWN_KEY`,
  `mergeOwnPage` and the one-page publish (`only`/`onlyKind` in the merge run, `ownPublished`
  events), `ownOf`, `ownWorkspace()` in the CLI, the scope's `required` refusal, the `personal`
  field in views, webhooks (`Personal`) and the repository, and `From: own-workspace`.
  `content`/`commerce match` change Main unless `--workspace` names one.
- **Tests:** `tests/own-workspaces-named.test.ts` (before and after), the retired-setting tests
  in `workspaces-default`, `workspace-merge-api` and `content-workspace-cli` (an edit to Main is
  taken with the setting still set; `workspace list` shows a migrated workspace); the CLI
  workspace tests name `--workspace` rather than relying on the setting.

### Decisions taken (unattended)

- The `personal` column stays in the database, unread but by migration 147: dropping it needs a
  contract step, for a major release.
- `GET workspaces/mine` stays, answering `enabled`, `contentLocked` and `editedAt` only.
- The header value `mine` is an unknown workspace (404), as any other name that is not a key.
- A workspace whose owner's account is gone is named from its old "Changes by X" name.
- The retired setting is reported for the environment variable and the config file's key both.

### Words beyond the approved ones

- Start-up warning and `upgrade check` line: "<setting> is no longer read: remove it". No
  back-office text was added.
