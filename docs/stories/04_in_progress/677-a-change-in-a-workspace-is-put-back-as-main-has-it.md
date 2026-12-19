# 677 — A change in a workspace is put back as Main has it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** none

## Story

As an editor, I want to put one changed item in my workspace back as Main has it, a page or a
file, so that I can undo one change without editing it back by hand or discarding the workspace.

## Context

Today the workspace's Changes panel drops a page's change ("Drop this change",
`DELETE /{key}/changes/{page}`, `docs/workspaces.md`). Files the workspace changed (types,
templates, forms, components, stylesheets and scripts) are listed as "changed" with nothing to
undo them, and the command line has no way to drop one change: `crombolo workspace discard`
throws the whole workspace away.

With approvals per workspace (`664`–`676`), a reviewer can reject one item; putting just that item
back and sending the rest again is the quickest way through.

## Decisions

Taken 2026-12-19, planning this story; drawn on the approvals board, artboards 7, 12 and 13.

- **"Undo change"** for pages and files alike, replacing "Drop this change".
- **Offered** in the Changes panel, in the actions of a changed item's own screen, in the tree
  menu of an item marked as changed, and on each rejected row of a sent-back workspace (`667`).
- **It asks first,** with `ask()`: "Undo the changes to <item>?", *Undo change* or *Cancel*. The
  command line does not ask.

## Acceptance criteria

- [x] Any item the Changes panel lists, page or file, can be put back as Main has it; a page or
      file the workspace made is removed from it.
- [x] Putting back a file clears the conflict it had with Main, and the item's mark in the trees.
- [x] Refused, naming why, while the workspace is read only (sent for approval, or staged), and
      for anyone who could not change that item in the workspace.
- [x] A type put back that pages in the workspace still use is refused, naming them, as a discard
      is (story `434`).
- [x] The change is recorded in the workspace's history, so it can be seen who put what back.
- [x] `crombolo workspace undo <workspace> <page or path>` (named `revert` when planned), with `--json`, and the same through
      the remote protocol.
- [x] Tests on both databases: a page, a type, a template and a file made in the workspace; the
      refusals; the command. A browser test of the panel's button.
- [x] Offered where the decisions place it, the rejected row once `667` is built; the words as above.
- [x] `docs/workspaces.md`, the CLI reference and the release notes.

## Built (2026-12-19)

- **Server** (`packages/server/src/workspaces.ts`): `DELETE /{key}/changes` `{ page | path }`
  (`undoChange`, `undoPage`, `undoFile`); `DELETE /{key}/changes/{page}` goes through the same
  checks and still answers 204. A page: `dropPage`, `dropPending`, `dropSchedule`, or, made
  there, deleted in the workspace with its branch. A file: `WorkspaceSchema.putBack`
  (`workspace-schema.ts`) brings it to Main's text or removes the workspace's copy, rebuilds
  its rows in one transaction, and the conflicts are settled again (`workspaces.settled`).
  Recorded as an `Undo` audit entry under the workspace. `GET /{key}/changes` answers `where`
  and `GET /{key}/files` `name` and `where`, for the panel's rows; `GET /{key}/marks` answers
  `undo`, what each marked item puts back.
- **A type its pages still use:** an undo answers "<Type> is used by News and Events, so its
  changes can't be undone.", from the `inUse` the workspace sync now reports
  (`packages/schema/src/sync.ts`, carried on `DefinitionsRefused`); the sync's own sentence is
  unchanged elsewhere. Also, `ContentTypeRepository.itemsStaying` counts a workspace's
  own copy of a type, which it missed, so a type made in a workspace with pages of it was
  deleted under them (a foreign-key failure) rather than refused.
- **Back office:** the Changes panel (`workspace-switch.js`) lists pages and files with
  `undoRows` (`workspace-client.js`) and *Undo change* (`workspace-undo.js`, asking with
  `ask()`); the Workspaces page's list uses it too. An entity action and condition
  (`workspace-undo-action.js`, `workspace-undo-condition.js`, registered in `workspaces.js`)
  put it in the Actions of an item's screen and the Umbraco trees' menus; the plugin's own
  type, data-type, form and workflow trees add it to their menus. No change to the fork.
- **Command line:** `crombolo workspace undo` (`packages/cli/src/commands/workspace/undo.ts`), named as the
  button is; `undo` is an undoable verb for the MCP tools, as `domains undo` is.
- **Not built here:** the rejected row of a sent-back workspace waits for story 667; "read only
  while sent for approval" waits for story 664's sent state (staged and merged are refused now).
- **Tests:** `tests/workspace-undo.test.ts` (both databases), `tests/workspace-undo-cli.test.ts`,
  `undoRows`/`undoOf` in `tests/workspace-backoffice.test.ts`, and
  `tests/browser/workspace-undo.browser.ts`.
