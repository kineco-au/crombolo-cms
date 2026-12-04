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

- [ ] Changing one property's name from the type editor changes that line and no other,
      comments above and below it included.
- [ ] A property added from the editor or `property add` lands in its tab, and the file
      still reads.
- [ ] A type made from the editor or `types new` is a file in its kind's folder.
- [ ] A renamed type's file, export and every import change together, and pages of that
      type keep their values.
- [ ] A write that would leave a file outside the form is refused and nothing is written.
- [ ] `docs/schema-as-code.md` says what a save keeps.
