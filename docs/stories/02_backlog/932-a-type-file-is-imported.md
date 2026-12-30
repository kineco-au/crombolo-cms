# 932 — A type file is imported from the back office

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 923, 1119, 1120

## Story

As someone who builds a site, I want to import a type exported from another site, in the back office or
from the command line, so that I don't make it again by hand.

## Context

Found while building 923. A page, block, media or member type is exported as a `.udt` file from its menu.
The server takes such a file, for a new type and over one already here. Nothing in the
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

## Plan

**Today.** The story was wrong in one thing: `crombolo types export` writes the site's own `.ts` files, not a `.udt`. Only *Export…* on an open type gives one, and no command reads or writes one.
The server's part is `importUdt` (`packages/server/src/adapters/content.ts`) with `readContentTypeUdt` (`content-type-udt.ts`), for a new type and over one of the same alias. Four things matter:

- A file names data types by key only, and carries none. One the site lacks refuses the whole import, naming the field and not the data type, so a file between two sites that weren't copied from each other is often refused.
- A new type goes to the top: no folder is taken.
- Nothing says beforehand what would change.
- After `1119` a page, block or media type is imported only in a workspace. Member types are Main's, and are refused in a workspace.

1. **`importUdt` takes a folder,** and answers without writing when asked to: the name, the fields added, changed and taken away, what is left out, and the values that would be lost, by what saving the type uses.
2. **The dialog,** in `packages/backoffice-host/plugin/type-tree.js` and `definition-type-tree.js`, asks for that answer, then sends the file.
3. **`crombolo types import <file>`** with `--workspace`, `--profile`, `--over <type>`, `--folder` and `--dry-run`. For a member type no workspace is named.
4. **The refusal** says that the data type isn't on this site, with the field, and to add it first.

**To be decided:** the three things above. None is settled by what came since; Main being read only settles only that the menu is offered in a workspace, and for member types in Main.

**Drawn on a design board first:** *Import…* in the menus; the dialog for a new type and for one over a type, with what changes and is lost; a refusal; what is left out; and several files, if so decided.

**Tests, failing first:** a new `tests/type-file-import.test.ts` for each kind, in a workspace and in Main for member types, with the folder, the dry run and each refusal, on SQLite and Postgres; the command's; one browser test.

**What may break:** nothing stored: there is no migration. An older site answers that it can't.

**Order:** after `1119` and `1120`. Importing a type joins the type pairs of `938`, as making and changing one do. Size M.

## Acceptance criteria

- [ ] The screens are drawn on a design board and approved first.
- [ ] A file is imported as a new type, into the folder chosen: page, block and media types in the workspace that is open,
      member types in Main.
- [ ] A file is imported over the type it describes, saying what changes and what is lost, as saving it does.
- [ ] What 923 refuses or leaves out is said in the screen, by name.
- [ ] It asks for the rights that making or changing the type asks for, and a workflow that covers types covers it.
- [ ] `crombolo types import <file>` does the same, with `--workspace`, `--profile` and a way to say
      which type it goes over.
- [ ] Unit tests of both, a browser test of the screen, docs and release notes.
