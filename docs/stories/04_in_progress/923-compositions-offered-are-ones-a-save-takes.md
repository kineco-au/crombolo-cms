# 923 — Compositions offered are ones a save takes, and nothing is left out silently

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 904

## Story

As someone building types, I want to be offered only the compositions I can use, and to be told when something I asked for isn't there, so that a type is what I meant it to be.

## Context

Found while building `904`, and left by it:

- the list of compositions offers a type with a field that varies by language to a type that doesn't vary, and pages and block types to a form's type not saved yet; the save refuses both;
- `crombolo types update <type> --workspace <name>` says the site has no such type, for one made only in that workspace;
- a type imported from a `.udt` file whose composition the site doesn't have is made without it, and nothing says so.

## Acceptance criteria

- [x] Tests show each first.
- [x] The list of compositions leaves out what a save would refuse for a type that doesn't vary by language, and for a form's type not saved yet. The back office's request may say more than Umbraco's does, as an optional field.
- [x] `crombolo types update --workspace` finds a type made only in that workspace, and so do `show`, `remove` and whatever else takes a type's name.
- [x] An imported `.udt` whose composition the site doesn't have is refused, naming what is missing.
- [x] No migration, no new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **The list.** The request may say `variesByCulture` and `isForm` (media types the first alone), optional overrides of Umbraco's contract.
  `refusedCompositions` (`schema-files.ts`) reads the definitions and leaves out what the save would refuse. Unsaid, a saved type goes by how
  it was saved, and nothing is left out for a new one. What is already chosen stays, to be taken off.
- **The back office** knows both as the type is edited, saved or not: `type-compositions.js` extends Umbraco's two composition repositories
  and reads the open type. It has a unit test of what it asks.
- **The refusal** names the field: *"intro" has a field that varies by language, "Opening words", so this type must vary by language too*.
- **`--workspace`.** `TypesCommand` (`workspace-types.ts`) lays the workspace's changes, merged with Main's, over a temporary copy of the
  site's definitions, and every `types` command that takes a type's name reads that, as does `components new`. A change says which text it was made from, so it
  is written as it is and `876`'s merging still holds. A check compares with the workspace as it was, so an earlier change there
  refuses nothing. A field or data type made only there is found too. `types show` and `types list` gained the flag, and open no workspace.
- **`.udt`.** Umbraco's import makes the type without the composition and says nothing, which is no reason to do the same: it is refused.
  Umbraco writes `Compositions` inside `Info`, and `Master` for a type inherited from; neither was read, so every composition in Umbraco's own file was lost.
  Both are now read, and an export writes them there, and beside it for earlier releases.
- A type allowed beneath it is still left out, as Umbraco does, since two types may each allow the other; a notification names it.
- No command imports a `.udt` type, so there was nothing to change on the command line.
- Tests: `types-in-workspace-cli`, `composed-types`, `content-type-transfer`, `contract`, `new-forms-backoffice`.
- **Seen on a site of its own:** the picker on a page type that doesn't vary, one that does, each changed and not saved, a new form's type, and
  types with a composition chosen; and both imports. The import dialog was opened by script: Components lists types in a tree of its own,
  which has *Export…* on an open type and no *Import*, so nobody reaches it on screen.
- `tests/browser/type-tabs.browser.ts` has a test of the first and of a new form. They have not been run, and wait for CI.
