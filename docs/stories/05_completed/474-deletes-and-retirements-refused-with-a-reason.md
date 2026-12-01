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

- [x] **A type** with anything made of it, in Shared, a workspace or the recycle bin, is
      refused `409 InUse` with a reason, force or not.
- [x] **A template** used by a page's draft, published version or workspace copy is refused
      `409 InUse` naming the pages. One no page uses is retired: its file goes and nothing
      lists or offers it, but its row stays, so history is not rewritten. A rollback to a
      version whose template is retired keeps the page's current one; a template made again
      under the alias comes back with its key.
- [x] **Type files merge as types:** where the lines overlap, Shared's file is the base and
      what the workspace has that Shared lacks is laid over it. A property or setting only
      one side changed takes the change; a property only one side removed goes; allowed
      children, compositions and templates are joined. A property or setting both changed
      differently, or a property removed on one side and changed on the other, is a
      conflict.
- [x] **The same alias made in two workspaces:** the second merge is refused, asking for an
      update from Shared, which joins the two on Shared's key with every value kept; the
      merge then adds the workspace's properties to Shared's type.
- [x] **Removing a definition an open workspace changed** is refused the same way from the
      command line's schema edits (`409 in-workspace`, naming no workspace; `force` for an
      administrator) and is a blocker on another workspace's merge, which has no force.
- [x] **Tests** for each, and `docs/remote-protocol.md` and `docs/workspaces.md` updated.

## Decided (2026-12-01)

- **Type files merge additively,** git-like: Shared's is the base and the workspace's are
  laid over it, rather than resolved property by property in a screen. Only a genuine
  contradiction stays a conflict, answered with the whole file as before.
- **Two types made under one alias** are joined only by updating from Shared, in the
  workspace, where its pages move onto Shared's type before anything reaches Shared.
- **A template is retired, not deleted,** so a page's history keeps the template each
  version had; a rollback to a version whose template is retired keeps the current one.
  Keeping deleted template code to render old versions was considered and dropped: its
  imports may have moved on, and it would be code outside the codebase.

## Built

- **`type-file-merge.ts`** (`mergeTypeFile`), used by `workspace-schema.ts`'s `mergeOf` for
  a type's file the lines cannot merge, in a merge and in an update from Shared; a merge's
  conflict between two types under one alias says to update from Shared
  (`FileConflict.otherType`).
- **`#yieldAlias`** hands back the values on properties Shared's type lacks, and the copy
  being saved takes them on the properties the merge added.
- **`ComponentRepository.delete`** retires a template (`trashed` on its node, its type
  links and file removed); `byKey` hides a retired one; `save` brings one back under its
  alias. **`#rollbackTemplate`** keeps the current template for a retired one.
- **The 500s:** a type with anything made of it, and a template a page uses, are refused
  `409 InUse`; removing a definition an open workspace changed is refused from
  `schema/edits` and is a blocker on another workspace's merge.
- **Tests:** `type-file-merge.test.ts` (each rule), `workspace-schema-api.test.ts` (two
  workspaces adding properties to one type; one alias in two workspaces joined with every
  value), `workspace-merge-api.test.ts` (a template refused, retired, rolled back to and
  made again), `template-keys.test.ts` (a retired template's keys find nothing but are kept).
- **Docs:** `docs/workspaces.md`, `docs/rendering.md`, `docs/remote-protocol.md`.

## Open

- A rollback to a version whose template is retired keeps the current one without saying
  so: the CLI's rollback reads only success from the server, and the back office's is
  Umbraco's dialog. Saying it needs both carried through.
