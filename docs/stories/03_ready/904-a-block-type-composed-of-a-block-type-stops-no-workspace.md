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

- [ ] A test shows it first, and the story says what an import can bring and which way was chosen.
- [ ] What Main accepts and what the definitions accept are the same, in the back office, over the API, and from the command line.
- [ ] The list of compositions offers only what a save accepts.
- [ ] A site that already has one has a way through: a type save in a workspace is answered with the reason and the type's name, never a 500, and the composition can be taken off in Main and in a workspace.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
