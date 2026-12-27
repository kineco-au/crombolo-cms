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

- [ ] Tests show each first.
- [ ] The list of compositions leaves out what a save would refuse for a type that doesn't vary by language, and for a form's type not saved yet. The back office's request may say more than Umbraco's does, as an optional field.
- [ ] `crombolo types update --workspace` finds a type made only in that workspace, and so do `show`, `remove` and whatever else takes a type's name.
- [ ] An imported `.udt` whose composition the site doesn't have is refused, naming what is missing.
- [ ] No migration, no new command. The docs say so, with tests on SQLite and Postgres and release notes.
