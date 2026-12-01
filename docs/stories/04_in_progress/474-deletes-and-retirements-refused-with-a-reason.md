# 474 — Deletes and retirements refused with a reason

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** 434, 439

## Story

As an administrator removing a type or a template, I want to be told what still uses it, and
which open work changed it, so that a delete either goes cleanly or says why not, rather than
failing with a database error or pulling the ground from under someone's workspace.

## Context

Tests written against each case found:

- **Deleting a type with pages of it**, in Shared or only in a workspace, answers 500 with
  a foreign key error: `ContentTypeRepository.delete` counts nothing first.
- **Deleting a template a page uses** answers 500 the same way (`ComponentRepository.delete`).
- **The same alias made in two workspaces:** the second merge's conflict is right, but
  answering "theirs" fails with a unique constraint, as the workspace's own type is rebuilt
  beside Shared's.
- **Removing a definition an open workspace changed** is refused by the HTTP delete
  (`in-workspace`), but not by the command line's schema edits nor by another workspace's
  merge.

## Acceptance criteria

- [ ] **A type** with anything made of it, in Shared, a workspace or the recycle bin, is
      refused `409 InUse` with a reason, force or not.
- [ ] **A template** used by a page's draft, published version or workspace copy is refused
      `409 InUse` naming the pages; versions further back in history are left with no
      template so the delete can go.
- [ ] **"Theirs" on the same alias:** the workspace's pages move onto Shared's type, keeping
      values for the properties both have, and its own copy goes.
- [ ] **Removing a definition an open workspace changed** is refused the same way from the
      command line's schema edits (`409 in-workspace`, naming no workspace; `force` for an
      administrator) and is a blocker on another workspace's merge, which has no force.
- [ ] **Tests** for each, and `docs/remote-protocol.md` and `docs/workspaces.md` updated.

## Open

- On "theirs", values on properties only the workspace's own type had are lost: the person
  chose Shared's definition, but nothing lists what goes.
- Clearing old versions' template rewrites history: rolling back to one of them gives a page
  with no template.
