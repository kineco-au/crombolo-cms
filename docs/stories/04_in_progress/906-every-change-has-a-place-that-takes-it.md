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

- [ ] A test goes through every operation a workspace refuses, with the setting on and with a workflow covering its kind, and shows which have no place first. One added later to neither list fails it.
- [ ] In a workspace a Library item is copied as a page is, and a type is copied, imported, and given its template. Each is published, undone and discarded as one made there.
- [ ] A page type made in a workspace is given its template there, by either way of making one (`POST /template` answers *There is no page type* today), so a new kind of page takes one publish.
- [ ] Main takes directly, whatever the setting or a workflow says: making, renaming, moving and deleting folders, and moving a type in its tree. Who may do each is unchanged, and it is recorded.
- [ ] A folder that is not empty is not a way past the rule: one that would take items with it, to the bin or for good, is refused as those items are.
- [ ] The back office offers each action only where it is taken, and says nothing that sends a person to a place that refuses.
- [ ] The same from the command line, here and with `--profile`, and for an extension and an agent. No new command.
- [ ] The docs list which place takes what, with tests on SQLite and Postgres and release notes.
