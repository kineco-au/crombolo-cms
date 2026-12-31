# 1231 — A field’s editor and settings are a value in its type’s file, not a thing of their own

**Epic:** T — Types and templates · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1142, 1183, 1190

## Story

As a developer, I want a field to say which editor it uses and how it is set up, so that there is no second list of things to name, move, carry and keep in step beside the types.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries without needing it, after the recycle bin (`1150` to `1155`).

Read in the 0.118.0 code and in the vendored back office client, 2026-12-31. Nothing was run, and the trial below hasn't been done.

**Today a data type is a definition of its own.** Umbraco keeps an editor and its settings as a *data type*, and a property points at one. Crombolo kept that:

- a file in `components/data-types/` for each (story `527`), made with `dataType({ … })`, or one of the built-in set, which needs no file;
- a row in `data_type` for each, and `data_type_id` on every property. The row is a copy of the file: the files are the truth and the table is a cache of them (`docs/schema-as-code.md`);
- a tree of its own in the back office, with folders, an editor screen, *used by*, move, rename, delete and undo;
- its own part of the Management API (`packages/api-management/src/handlers/data-type.ts`), its repository (`packages/data/src/repositories/data-types.ts`, 882 lines), `crombolo types new data-type` and `types editors`;
- a name that must exist wherever a property names it, on this site and on any site a change is sent to.

A field's `type` is already an import: `title: { type: textstring, name: 'Title' }`. A form's field already takes its settings where it is written: `extensionField('acme-forms/postcode', { … })` (story `750`). That call is the only one the parser allows inside a type (`packages/schema/src/definition-parse.ts`).

**Can the back office client live without data types?** This decides the story, so it was read first.

| Part of the client | What it asks | Without a data type |
|---|---|---|
| **Drawing a page, a block, media** | An id on each property, and an answer to that id: an editor and its settings | Copes. The site can answer an id it made up from the type and the field. No change to the fork |
| **Adding a field in the type editor** | Its picker chooses a data type, or makes one and saves it before the type is saved | Doesn't cope. It needs a picker of editors of ours |
| **A field's settings** | A screen that works only inside a data type's own editor (`umb-property-editor-config`) | Doesn't cope. It needs a screen of ours |
| **Saving a type** | Sends the data type's id and nothing of its settings | Can cope: a property's `validation` is kept whole, and forms send their settings that way already (`747`) |

**So the story as written isn't one story.**

- *What people gain* is that a field is set up on the field, with no second list. That needs the parser, the sync and two screens of ours.
- *What it also asks* is that the table, `data_type_id` and every route go. About 33 source files read the table by name and 52 pass its id. The client needs an id for each field anyway, so something like the row would be made again. Nobody who uses or writes a site would see the difference.

**A risk the story didn't name: block grids.** The key of each area in a grid is worked out from its data type's key (`areaKeyFor`, `packages/schema/src/keys.ts`), and pages store those keys. A grid whose settings move onto a field gets another key, and the blocks in its areas are lost from sight unless the old keys are written with it.

**Also held by a data type's key:** a type's list view (`collection`), a picker's *ignore start nodes* (`dataTypeId` in the tree's requests), and an extension's fields.

**What a site with many data types meets at the upgrade:** nothing. Its files stay valid, and nobody has to rewrite one.

## What it waits for

- `1119`; `1142` is done. `1183` and `1190`, of this release, both rewrite what this changes: what a type's change costs, and how a type is built from its file.
- `932` waits for decision 1 here. `1047` doesn't.
- **Firm now:** the trial (step 1), and the design board. The rest waits.

## To decide

**1. How far it goes.**

| | Means | For | Against |
|---|---|---|---|
| **A, a field may hold its own settings; the table stays, unseen** | An editor and its settings are written on the field or imported from a file. The *Data Types* tree goes. The site keeps a row for each, made by the sync, that nobody sees or names | All that people gain, with no page's content touched | The table and its code stay, as a cache |
| **B, as first written: the table goes too** | A, and then every reader of the table reads the type | Less code, in the end | A second story as large as the first, over every editor, for nothing anyone sees |
| **C, nothing** | Data types stay | No work | The second list stays |

I recommend A, and to look at B again only if the row is in somebody's way.

**2. What becomes of a site's `components/data-types/` files.**

| | Means | For | Against |
|---|---|---|---|
| **A, they stay valid, as shared values** | `dataType({ … })` goes on compiling and is what a field imports | No site's files are rewritten | Two ways to write the same thing, in a file or on the field |
| **B, the upgrade writes them onto the fields** | `crombolo upgrade` rewrites each type's file and removes the folder | One way to write it | Rewrites files people wrote, and loses the one place to change a shared setting |

I recommend A.

**3. Where a shared value is changed in the back office.** Its own settings a field has on it, in the type's editor. For one that several fields import:

| | Means | For | Against |
|---|---|---|---|
| **A, from any field that uses it** | The field says *Shared by 6 fields*. Changing it asks: all six, or this field alone, which gives it settings of its own | Everything today's tree does can still be done in the back office | One more question to answer |
| **B, in its file only** | The field shows the settings and can't change them | Simple | Someone who changes types only in the back office loses something they can do today |

I recommend A.

**4. A change from 0.118.0 or before with a data type in it.**

| | Means | For | Against |
|---|---|---|---|
| **A, taken as a shared value** | Its file is one of the change's files, as now | Nothing to do on either site | None found: the file is the same file |
| **B, refused** | The other site upgrades first | No code for it | Breaks a pair of sites that works today |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The trial,** size S, before anything else and on a branch of its own: one type with a field whose settings are on it. The sync makes its row with a key from the type and the field. A page with that field is opened, saved and published, for each editor in `crombolo types editors`. A block grid is moved from a data type onto a field, and its blocks looked for. What fails is written here, and the maintainer decides from that whether the rest goes on.
2. **The form.** The parser takes `dataType({ … })` as a field's `type`, as it takes `extensionField`. `canonical.ts`, `definition-write.ts` and `validate.ts` follow, with a round trip test: read, write, the same text.
3. **The sync.** `sync.ts` makes and removes the row of a field's own settings. Its key is a function of the type's and the field's key, in `keys.ts`. For a grid the areas' keys are kept: moving settings onto a field writes the old ones, tried with a page that has blocks in every area.
4. **What it costs.** A change of a field's own settings goes through the one function of `1183`, as a data type's does now.
5. **The routes.** The client's reads of data types answer for these rows too. A type is saved with its fields' settings in what `747` uses, and the server writes them into the type's file. The routes that write a data type stay for a shared value.
6. **The screens,** as the board has it: a picker of editors, a field's settings, the question for a shared one. Our own, registered in place of the client's two, so the fork is changed only if the trial shows it must be. Then the *Data Types* tree goes, and an old address of one leads to the types that use it.
7. **The commands.** `crombolo types property add` and `update` take `--editor` and its settings, with the flags `types new data-type` has (`packages/cli/src/support/data-type-flags.ts`). `types new data-type` stays, and makes a shared value.
8. **The docs:** `docs/schema-as-code.md`, `docs/data-model.md`, the guides, `bun run generate`.

**What is risky.** Steps 3 and 6. A grid's keys are the one way content could be lost, so step 3 has its test before its code. The screens are most of the work.

## Acceptance criteria

- [ ] The trial's findings are in this doc before anything else is built.
- [ ] A site upgraded from 0.118.0 draws and saves every page as before, with its `components/data-types/` files untouched, on SQLite and Postgres.
- [ ] A field with its settings written on it works for every editor in `crombolo types editors`, in a page, a block, media, a member and a form.
- [ ] A block grid whose settings move onto a field shows every block it had.
- [ ] A field's settings are changed in a workspace, asked about where they cost content, published and undone, from the back office and with `crombolo types property`. No command is added.
- [ ] A shared value is changed from a field for all that use it or for that field alone, and says how many before it does.
- [ ] A change from a site of 0.118.0 that holds a data type is taken, and one is sent there or refused in words.
- [ ] The back office has no *Data Types* tree, and an old address of one leads somewhere useful.
- [ ] Every setting that the tree could change can be changed on a field.
- [ ] The pairs and sequences of `938` change a field's own settings, beside changing a shared value.
- [ ] No migration is planned; if one is needed it is undone in every test that rewinds.
- [ ] The docs and release notes say what a developer can write now, and that nothing has to be rewritten.

## Design

A design board is drawn and approved before the build:

- adding a field: the picker of editors, with the shared values a site has;
- a field's own settings, for a plain editor and for blocks;
- a shared value on a field: the count, and the question when it is changed;
- the types' trees without *Data Types*;
- in Main, read only.

## Size

L for what is recommended, after a trial of S. With the table gone too it would be two of L. It can be split after step 5: the files first, the screens after.
