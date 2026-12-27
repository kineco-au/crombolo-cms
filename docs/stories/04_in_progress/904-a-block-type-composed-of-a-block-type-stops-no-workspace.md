# 904 — A block type composed of another stops no workspace

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone building block types, I want to be told at once which types a block type can be made from, so that nobody's workspace stops working because of it.

## Context

Found while building `892`, 2026-12-26: Main accepts an element type composed of another element type, and the site's own definitions refuse it (*is a block type, and this takes compositions*).
After that every type save in a new workspace answers 500. From reading, the list of compositions offers an element type only other element types. The maintainer asked for every bug found to be
fixed in 0.116.0.

To settle first: whether an import from Umbraco, a schema file or a starter site can bring one. If a site can hold one legitimately, allowing it may be the fix instead.

## Acceptance criteria

- [x] A test shows it first, and the story says what an import can bring and which way was chosen.
- [x] What Main accepts and what the definitions accept are the same, in the back office, over the API, and from the command line.
- [ ] The list of compositions offers only what a save accepts. *So for page and block types and a saved form's type; see below for the two left.*
- [x] A site that already has one has a way through: a type save in a workspace is answered with the reason and the type's name, never a 500, and the composition can be taken off in Main and in a workspace.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **What can bring one.** The back office and the API, in Main and in a workspace: the list offered a page or block type every block type,
  and a block type nothing else. An imported `.udt`, the same way, as Umbraco makes block types from block types only. A type's
  file, `crombolo types … --compose` and a change from another site could not: each was refused. No starter site or template has one, and no
  importer of an Umbraco site ships.
- **What it did.** Main wrote a file it then could not read: every type save in a workspace was a 409 (no longer the 500 of the context), a workspace that
  made one could not be published, and the site refused to start.
- **Chosen: allowed, not refused.** A site can hold one legitimately, and refusing would leave it to be taken apart by hand. `mayName`
  (`packages/schema/src/definition.ts`) is the one rule, used where a definition is read, where it is written and by a save. The types in
  `packages/crombolo/src/schema.ts` say the same.
- **Found on the way: the types that ship.** *Menu*, *File* and the like were offered too, and a type made from one was saved with no file, so workspaces
  never had it, and the next publish of types removed it, or was refused where it had items. It is now written, importing the type from the package.
- **Found on the way: a form's type** was offered pages and block types, which its definition refuses by design (`740`). It keeps that rule: a save is refused
  by name (`formCompositionProblems` in `adapters/schema-files.ts`), and the list leaves them out, except one already chosen, so that it can be taken off.
  A form's type not saved yet is not known to be one when the list is asked for, so it is still offered them; its save is refused.
- Left as it was: a type that doesn't vary by language is offered one with a field that does, and its save is refused saying why. The list is asked for
  without saying whether the type varies.
- **A way through.** A block type is taken off in Main and in a workspace. A form's type already made from a page is taken off in Main, or in its file:
  a workspace is not built until then, and its answer names the type (`definitions-refused.ts`).
- The list still offers a block type only block types, as Umbraco's does, though a file may name a page type or a composition.
- `tests/composed-types.test.ts`: every type offered is saved, written, published and followed by a type save in another workspace. The back office
  saves through the same API as these tests; it was not tried in a browser.
