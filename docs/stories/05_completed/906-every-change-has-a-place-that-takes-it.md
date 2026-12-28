# 906 — Every change has a place that takes it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 703, 684

## Story

As someone working on a site where Main takes changes only from a workspace, I want every change to be possible in one of the two, so that I am never sent back and forth between them.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`: making a Library folder and copying a Library item are refused in a workspace (*…are
changed in Main*) and in Main (*make this change in one*).

By reading, what a workspace refuses (`WORKSPACE_REFUSALS`) and Main covers as well: folders of the Library, of blueprints, of types and of template, script and stylesheet files; copying,
moving and importing types; a page type's template made alone. The recycle bin, a page's host names and its notifications are Main's and already let through (`docs/workspaces.md`). The same is
likely where a workflow covers the Library or types, without the setting. The maintainer asked for every bug found to be fixed in 0.116.0.

Decided: what makes something that should be reviewed is taken by the workspace; what only arranges things is taken by Main directly.

Member types are the site's own and no workspace holds them (`540`), so they have no place either. Decided: the setting does not cover them, and they are changed in Main. A workflow that covers
types still does, as they say which member fields are sensitive: an administrator goes ahead with a reason, as for other kinds.

## Acceptance criteria

- [x] A test goes through every operation a workspace refuses, with the setting on and with a workflow covering its kind, and shows which have no place first. One added later to neither list fails it.
- [x] In a workspace a Library item is copied as a page is, and a type is copied, imported, and given its template. Each is published, undone and discarded as one made there.
- [x] A page type made in a workspace is given its template there, by either way of making one (`POST /template` answers *There is no page type* today), so a new kind of page takes one publish. (Built by 892 for `POST /template`.)
- [x] Main takes directly, whatever the setting or a workflow says: making, renaming, moving and deleting folders, and moving a type in its tree. Who may do each is unchanged, and it is recorded.
- [x] A folder that is not empty is not a way past the rule: one that would take items with it, to the bin or for good, is refused as those items are.
- [x] The back office offers each action only where it is taken, and says nothing that sends a person to a place that refuses. (Its browser tests passed in CI run 52128963788 on the release commit.)
- [x] The same from the command line, here and with `--profile`, and for an extension and an agent. No new command.
- [x] The docs list which place takes what, with tests on SQLite and Postgres and release notes.

## Implementation

- `tests/every-change-has-a-place.test.ts` sends every id of `WORKSPACE_REFUSALS` to Main, with the setting and with a
  workflow; an answer *Covered* fails it. A member type under a workflow has a place with a reason. Before anything was changed it listed 42.
- `kinds-in-main.ts`: `KindItem.arranges` (folders, tree moves) is let through; `KindItem.mainOnly` (member types) is let through by
  the setting and takes a reason for any act under a workflow, its refusal naming no workspace (`covered.mainOnly`).
- `document-writes.ts`: copying a Library item, copying types, importing types and a page type's template by id moved to
  `WORKSPACE_OPERATIONS`. A copy and an import go through the same code as making and saving a type (`adapters/content.ts`), so they are
  checked, given a version and recorded in Main too.
- `type-kind-change.ts`: a type is made another kind in a workspace, on its own copy of the files.
- A Library folder that holds items is refused by `trashFolder` while the Library is covered; folders of types and files are
  deleted only when empty, as before.
- Renaming a folder of actions with actions in it changes their addresses, and a form's folder is part of what draws it, so both are still covered.
- Found on the way: `DELETE /element/{id}` was never asked of Main's gate. It is now.
- Back office: `MAIN_ALONE` (`workspace-bar-model.js`) hides in a workspace what none takes; a member type's prompt asks for the reason alone.
- Settings → Schema's import is taken by Main: it brings only `schema.ts`, languages, member types and user groups, each changed in Main by
  hand. One bringing a member type takes a reason under a workflow covering types. A test holds that it refuses every other type, forms and workflows.
- An agent copies a Library item in a workspace (`tests/mcp-cli.test.ts`), and an extension copies a type there (`tests/extension-workspace.test.ts`).
  No permission has ever let an extension reach the Library, in Main or in a workspace (`API_PERMISSIONS`, `bundle-api.ts`); that is as it was.
- The back office criterion is left open: its models are tested, and CI's browser run settles the rest
  (`tests/browser/covered-kind-prompt.browser.ts`, `library.browser.ts`).
- Docs: `docs/workspaces.md`, "Which place takes what"; `docs/workflows.md`, "What Main takes all the same".
