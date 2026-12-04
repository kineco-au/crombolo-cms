# 497 — A save edits a type's file in place and keeps its comments

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496

## Story

As someone who edits a type by hand and in the back office, I want a save to change only
what was changed, so that my comments and the order I chose survive.

## Context

Story 496 reads the files. The type editors, the command line and a hosted site's schema
landing in its checkout all write them. Today each writes a whole TOML file, which is why
comments are lost.

## What to build

- **One writer** for the type editors, the CLI (`types new`, `property add`, `update`,
  renames) and schema arriving in a checkout.
- **An edit touches its own node.** Comments and hand-made order elsewhere in the file are
  left as they were.
- **A new file is written canonically,** in its kind's folder, named for its alias.
- **A rename** renames the export, the file and every import of it, and records itself so
  stored values follow. A hand edit that renames says so the same way, or the check sees
  a removal and an addition.
- **A move between folders** moves the file and rewrites the imports that named it.
- **`types new` and `property add`** write the new form.

## Not in this story

- Renaming or moving a type's template with it: 498 for the rename, 500 for the move.
- The Source tab (501).

## Acceptance criteria

- [x] Changing one property's name from the type editor changes that line and no other,
      comments above and below it included.
- [x] A property added from the editor or `property add` lands in its tab, and the file
      still reads.
- [x] A type made from the editor or `types new` is a file in its kind's folder.
- [x] A renamed type's file, export and every import change together, and pages of that
      type keep their values.
- [x] A write that would leave a file outside the form is refused and nothing is written.
- [x] `docs/schema-as-code.md` says what a save keeps.

## Decided

- **Compare and patch.** The writer compares the file's syntax with the saved type and
  yields text edits; no caller says what it changed. A property is matched by its key, so
  a rename is told from a removal and an addition.
- A type kept in TOML stays TOML when saved.
- A `key` is written only when it is not the one the alias gives; one written by hand is
  never removed. A default is not added, and one written by hand stays.

## Built

- `packages/schema/src/definition-write.ts`: the saved type as a tree of what the file
  should say, a canonical printer, and `patchDefinition`, which changes a value on its
  own line, carries an item's lines (comments, blank lines above, comma) when a body is
  put in another order, and works the imports out again. `followDefinition` rewrites an
  importer. Every result goes through `readDefinition` before it is returned.
- `packages/schema/src/definition-edit.ts`: `definitionEdits` (a change as file edits,
  with the move and the importers), `newDefinitionEdit`, `writesDefinitions`.
- Callers: the back office writer (`schema-files.ts`: save, remove, rewrite, and a
  pre-save problem when a type could not be written), the sync's keys (`export.ts`), and
  the command line (`type-edit.ts`, `rename.ts`, `types new`), whose check against a copy
  now copies the definitions under `components/` too.
- Tests: `tests/definitions-write.test.ts`, and the 496 cases in `tests/schema-boot.test.ts`
  and `tests/cli.test.ts` now edit where they were refused.

## Not as planned

- **A new type is TypeScript only on a site that already has TypeScript definitions,**
  and only when everything it names can be imported; otherwise it is TOML, as before.
  Both forms are read until 509, and a TypeScript file cannot import a TOML type.
- **A new composition** made in the back office or with `types new` is written under
  `components/pages/`: nothing in the saved type says it is a composition. Story 500
  lists types by kind and is where that is said.
- **Schema arriving in a checkout, a workspace and `--to` another site** still carry
  TOML (505). A TypeScript type is refused in a workspace, and `--to` refuses a change
  to one.
- **Imports in a template** are not rewritten on a rename (498).
- A one-line list or object whose shape changes is written again whole, so a comment
  inside it is lost; one item to a line keeps them.
