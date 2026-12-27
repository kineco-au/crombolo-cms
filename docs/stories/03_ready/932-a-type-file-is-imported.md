# 932 — A type file is imported from the back office

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** none yet
**Depends on:** 923

## Story

As someone who builds a site, I want to import a type exported from another site, in the back office or
from the command line, so that I don't make it again by hand.

## Context

Found while building 923. A page, block, media or member type is exported as a `.udt` file from its menu, and
by `crombolo types export`. The server takes such a file, for a new type and over one already here. Nothing in the
back office offers it, and there is no command: only a program calling the API can use it.

923 settled what an import does: one that lacks a composition is refused by name, and a type allowed beneath
that the site doesn't have is left out and named.

## Decisions

For the maintainer, before it is built:

1. **Where *Import…* is:** in the menu of each tree of types and its folders, beside *Create*, or also in the
   type's own menu, for a file over it.
2. **What is shown before it goes ahead:** the type's name, its fields and what is left out, or the outcome
   alone.
3. **Several files at once:** in the order they need each other, or one at a time.

## Acceptance criteria

- [ ] The screens are drawn on a design board and approved first.
- [ ] A file is imported as a new type, into the folder chosen, in Main or the workspace that is open, for
      page, block, media and member types.
- [ ] A file is imported over the type it describes, saying what changes and what is lost, as saving it does.
- [ ] What 923 refuses or leaves out is said in the screen, by name.
- [ ] It asks for the rights that making or changing the type asks for, and a workflow that covers types covers it.
- [ ] `crombolo types import <file>` does the same, with `--workspace`, `--profile` and a way to say
      which type it goes over.
- [ ] Unit tests of both, a browser test of the screen, docs and release notes.
