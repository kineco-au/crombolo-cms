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

- [x] The Library tree, its children and siblings, and search show a group with a folder that folder and
      what is in it, and the way down to it, as Media does. Item lookups and ancestors stay open, as
      Media's do, so a picker can name what a page already holds.
- [x] Reading an element or folder outside the folder, its versions or audit log, is refused; so is every
      write to one, or into one: create, save, publish, unpublish, copy, move (from and to), trash,
      restore, rollback, and making, renaming, moving and trashing a folder.
- [x] The recycle bin needs the whole Library, as Media's does.
- [x] The same writes are refused from the command line, through `ElementOperations`.
- [x] A picker whose data type ignores start nodes still sees the whole Library.
- [x] Migration 135: every group with the Library section and no Library folder gets the whole Library.
- [x] A group made with the Library section and no Library folder, in the back office, from a group file
      or by an import, gets the whole Library.
- [x] `docs/architecture.md` and `docs/backoffice-hosting.md` say so; the release notes list it with the
      migration.
- [x] Unit tests for the API, the operations, the migration and new groups.

## Built

- `authorize` (`packages/api-management/src/authorization.ts`): `ELEMENT_RULES` names the places each
  Library operation acts on, checked against `startNodes.element` with a new `NodeLookup.elements`; the
  top level and the bin need the whole Library. `GetElementBatch` checks every id.
- The tree, children, siblings, search and recycle bin (`handlers/element.ts`) go through the same
  start-node helpers as Media (`start-node-trees.ts`, now generic). The pickers' `#forPicker` already gave
  a data type that ignores start nodes the whole Library, and is unchanged.
- `ElementOperations` checks each write's places with `withinLibrary` (`policy.ts`), so the command line
  is held to the folder too; `ContentPrincipal.startNodes.element` is optional, and absent means all.
- Found on the way: the Library's tree rows carried no folders in `ancestorKeys`, so no folder check could
  have worked; `shape` in `adapters/elements.ts` now gives each row its folders and elements above it.
- Migration 135 (`group-library-start.ts`), and `UserGroupRepository.save` gives the whole Library to a
  group newly given the Library with no folder. The version moved to 0.104.0 for it.
- Tests: `tests/library-start-folder.test.ts`.
