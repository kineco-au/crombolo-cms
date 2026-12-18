# 635 — A group limited to a Library folder works in that folder alone

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As an administrator, I want a group I give one Library folder to see and change only what is in that
folder, so that the limit I set is the limit they have.

## Context

A group's Library start folder is set in the group editor and by `users groups new|update
--library-start-at`, and the signed-in user carries it (`startNodes.element`). Nothing checks it: the
Library tree, item lookups and search, reading an element, and every Library write, through the
Management API or the command line (`ElementOperations`), reach the whole Library. Content and Media
have always checked theirs.

A group with no Library folder set, which is how a group made in the back office, from a group file or
by an import starts, reaches the whole Library today. Decided 2026-12-18: such a group keeps it. A
migration gives the whole Library to every group with the Library section and no Library folder, and a
new group given the Library gets the whole of it unless a folder is chosen.

**Found** while checking what 0.103 enforces before the outside security test (`622`).

## Acceptance criteria

- [ ] The Library tree, its children and siblings, item lookups, ancestors and search show a group with a
      folder that folder and what is in it, and the way down to it, as Media does.
- [ ] Reading an element or folder outside the folder, its versions or audit log, is refused; so is every
      write to one, or into one: create, save, publish, unpublish, copy, move (from and to), trash,
      restore, rollback, and making, renaming, moving and trashing a folder.
- [ ] The recycle bin needs the whole Library, as Media's does.
- [ ] The same writes are refused from the command line, through `ElementOperations`.
- [ ] A picker whose data type ignores start nodes still sees the whole Library.
- [ ] Migration 135: every group with the Library section and no Library folder gets the whole Library.
- [ ] A group made with the Library section and no Library folder, in the back office, from a group file
      or by an import, gets the whole Library.
- [ ] `docs/architecture.md` and `docs/backoffice-hosting.md` say so; the release notes list it with the
      migration.
- [ ] Unit tests for the API, the operations, the migration and new groups.
