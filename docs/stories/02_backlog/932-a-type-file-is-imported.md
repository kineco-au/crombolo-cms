# 932 — A type file is imported from the back office

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 923, 1119, 1120

## Story

As someone who builds a site, I want to import a type exported from another site, in the back office or
from the command line, so that I don't make it again by hand.

## Context

Found while building `923`. Read again in the 0.118.0 code, 2026-12-31, and nothing run.

- **What there is.** *Export…* on a page, block, media or member type gives a `.udt` file. The server takes one, as a new type or over one with the same alias: `importUdt` (`packages/server/src/adapters/content.ts`) with `readContentTypeUdt` (`content-type-udt.ts`), behind the routes in `packages/api-management/src/handlers/content-type.ts`. Nothing in the back office offers it, and no command does.
- **The vendored client has an *Import* action** for a page type. Our own trees (`type-tree.js`, `definition-type-tree.js`) don't show it.
- **`crombolo types export`** writes the site's own `.ts` files, not a `.udt`.

**What an import does now:**

- A data type is named by its key alone, and none is carried. One the site lacks refuses the whole file: "The data type for 'x' is not on this site." So a file between two sites that weren't copied from each other is often refused.
- A composition the site lacks refuses it, by name. A type allowed beneath that the site lacks is left out and named (`923`).
- A new type goes to the top: no folder is taken.
- Nothing says beforehand what would change or be lost.

## What it waits for

- **`1119`:** a page, block or media type is imported only in a workspace. Member types stay in Main, and are refused in a workspace.
- **`1120`** for `--workspace` and `--new` on the command. **`1183`** for what a change to a type costs, in one place.
- **The maintainer's answer on `1231`.** If a data type loses its key, a `.udt` names nothing the site can find. So decision 1 is made with that one.

`923` is done. The design board can be drawn first; every step of the build waits.

## To decide

**1. Which file it takes.**

| | Means | For | Against |
|---|---|---|---|
| **A, the site's own type file (`.type.ts`)** | A type copied from another Crombolo site as the file it is there, from its folder or `crombolo types export` | It names data types by name, not by a key. It is the form everything else uses, and a person can read it | *Export…* gives a `.udt` today, so it must give this too |
| **B, `.udt`** | What *Export…* gives now | The server's part is there | Often refused, as above, and worse after `1231` |
| **C, both** | The file says which it is | Nothing is turned away | Two readers, two sets of refusals, for good |

I recommend A, with *Export…* giving the same file. The routes that take a `.udt` stay as they are, for a program that uses them.

**2. Where *Import…* is.**

| | Means | For | Against |
|---|---|---|---|
| **A, in the menu of each tree and its folders, beside *Create*** | A file whose alias is here already is offered as a change to that type | One place, and the file says what it is | Someone on a type has to go up to its folder |
| **B, also on a type** | *Import…* there goes over that type | Where someone looks to replace one | Two ways, and a file for another type must be refused there |

I recommend A.

**3. What is shown before it goes ahead.**

| | Means | For | Against |
|---|---|---|---|
| **A, what it does** | The name, the fields added, changed and taken away, what is left out, and what content would lose | The same question as saving the type asks | A dialog more |
| **B, the outcome alone** | It goes in, and says what was left out | Quick | A field and its content can be gone before anyone reads of it |

I recommend A. In a workspace nothing is live yet, but a loss is easier to see here than among its changes.

**4. Several files at once.**

| | Means | For | Against |
|---|---|---|---|
| **A, several, put in the order they need each other** | Five types that use each other go in together, or none does | How types come: a page type and its blocks | More to draw and to refuse |
| **B, one at a time** | Each by itself, a composition before what uses it | Smaller | The person works out the order. Two types that allow each other are never whole at first |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `importUdt`, the type trees and the type commands again** once `1119`, `1120` and `1183` are in and `1231` is decided.
2. **What an import does** is a function of the files and the site's types: for each, new or over one, its folder, the fields added, changed and gone, what is left out, what is refused, and the order. Exported from its own file, `packages/schema/src/type-import.ts`, and tried with a table and no site.
3. **The routes** are the back office's own, beside the others under `types/`. One answers what would happen and writes nothing. The other does it, all files or none, through the same save as the type editor, so its rights, its workflow and its questions are the same.
4. **`crombolo types import <file…>`** with `--workspace` and `--new`, `--profile`, `--folder`, `--dry-run`, and `--accept` for what content loses, as the other type commands have. A file whose alias is here goes over that type, so no flag names it. For a member type no workspace is named.
5. **The back office,** as the board has it: *Import…* in `type-tree.js`, `definition-type-tree.js` and `types-tree.js`, the dialog in a file of its own. *Export…* gives the `.type.ts` file.
6. **The docs:** `docs/schema-as-code.md`, the guide on types, `bun run generate`.

**What is risky.** A type file is code by its form. It is read by the static parser (`definition-parse.ts`) and never run; a test gives one that calls something and sees it refused.

**The first failing test:** `tests/type-file-import.test.ts`, a type exported from one site and imported into another that was not copied from it.

## Acceptance criteria

- [ ] A `.type.ts` file is imported as a new type, into the folder chosen: page, block and media types in the workspace that is open, member types in Main.
- [ ] A file whose alias is here is imported over that type, saying what changes and what is lost first, as saving it does.
- [ ] What `923` refuses or leaves out is said in the screen, by name. A data type the site lacks is said with the field, and nothing is changed.
- [ ] Several files go in together, in the order they need each other, all or none.
- [ ] *Export…* gives a file that *Import…* takes.
- [ ] A file is read and never run.
- [ ] It asks for the rights that making or changing the type asks for, and a workflow that covers types covers it.
- [ ] `crombolo types import <file…>` does the same, with `--workspace`, `--new`, `--profile`, `--folder` and `--dry-run`.
- [ ] Importing a type joins the type pairs and sequences of `938`, as making and changing one do.
- [ ] Tested on SQLite and Postgres, with one browser test of the screen. There is no migration.
- [ ] The screens match the approved board. The docs and release notes have it.

## Design

A design board is drawn and approved before the build:

- *Import…* in the menu of a tree and of a folder;
- the dialog for a new type, for one over a type, and for several;
- what is lost, what is left out, and a refusal.

## Size

Nearer L than M, with several files and *Export…* changed. M with one file at a time.
