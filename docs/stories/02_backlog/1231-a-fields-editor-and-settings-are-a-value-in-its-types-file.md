# 1231 — A field’s editor and settings are a value in its type’s file, not a thing of their own

**Epic:** T — Types and templates · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1142, 1183, 1190

## Story

As a developer, I want a field to say which editor it uses and how it is set up, so that there is no second list of things to name, move, carry and keep in step beside the types.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries without needing it, after the recycle bin (`1150` to `1155`).

**Today a data type is a definition of its own.** Umbraco keeps an editor and its settings as a *data type*, and a property points at one. Crombolo kept that:

- a file in `components/data-types/` for each (story `527`), or one of the built-in set, made with `dataType({ … })`;
- a row in `data_type` for each, with a copy for each workspace that changed it, and `data_type_id` on every property;
- a tree of its own in the back office, with folders, an editor screen, *used by*, move, rename, delete and undo;
- its own part of the Management API (`packages/api-management/src/handlers/data-type.ts`), its repository (`packages/data/src/repositories/data-types.ts`, 882 lines), `crombolo types new data-type` and `types editors`;
- an alias that must exist wherever a property names it, on this site and on any site a change is sent to.

131 source files and 152 test files name a data type (counted by name, 2026-12-31; many only pass one through).

**A type's file already says most of it.** A property's `type` is an import: `title: { type: textstring, name: 'Title' }`, `blocks: { type: pageBlocks, name: 'Blocks' }` (`docs/schema-as-code.md`, "The form"). And a form's field already takes its settings where it is written: `extensionField('acme-forms/postcode', { … })` (story `750`).

**What is proposed.** A field's `type` is an editor with its settings, and nothing more:

- a built-in one by name, as now (`textstring`);
- one with settings, written on the field or exported from any file and imported by the fields that share it;
- no row, key, alias, tree or folder of its own. What two sites must agree on is the type's file.

A change of the settings is then a change of a type's file, costed as a field given another editor is (`1130`, `1131`, `1142`, `1183`).

**The risk is the back office.** The vendored client asks for a data type by id to draw each property's editor, and its type editor picks or makes one for a new property. The site would answer with one made up from the field. Whether the client can be served that way without a large change to the fork is not known.

All of this was read in the 0.118.0 code and not run. The first step holds it with a trial, and this story is not built if the trial fails.

## To decide

**1. What becomes of a site's `components/data-types/` files.**

| | Means | For | Against |
|---|---|---|---|
| **A, they stay valid as shared values** | `dataType({ … })` goes on compiling and is what a field imports; the folder is only a folder | No site's files are rewritten; an upgrade changes nothing a developer wrote | Two ways to write the same thing, in a file of its own or on the field |
| **B, the upgrade writes them onto the fields** | `crombolo upgrade` rewrites each type's file and removes the folder | One way to write it | Rewrites files people wrote, and loses one place to change a shared setting |

I recommend A.

**2. Where settings are changed in the back office.** The *Data Types* tree goes, and a field's settings are changed on the field in its type's editor. A shared value is changed in its file, or (to decide) from any field that uses it, with the count of fields it changes. It needs a design board.

**3. What a site sent a change from 0.118.0 or before does with a data type in it.** Taken as a shared value, or refused with the reason.

The maintainer chooses each before the build.

## Plan

An outline. It is planned in full before it is built.

1. **A trial, before anything else:** on a branch, the Management API answers the client's requests for data types from the fields of the types' files, with no row behind them. A type is opened, a field's settings changed and saved, a property added with a new editor, and a page of each editor in `crombolo types editors` drawn and saved. What the fork must change is listed. The maintainer decides from that whether the story goes on.
2. A field's `type` takes an editor with settings; `dataType({ … })` is that value (as decided in 1).
3. `data_type` and `data_type_id` go by migration, in two releases: unread first, then dropped. What read them (search, queries, language use, a workspace's copies) reads the type's file as it is built (`1190`).
4. The tree, its folders, the Management API's writes and the commands for a data type go, as decided in 2. `crombolo types new` and `types property` take the editor and its settings.
5. A change sent to or from a site of an earlier release, as decided in 3.
6. The docs (`docs/schema-as-code.md`, `docs/data-model.md`), the guides and `bun run generate`.

## Acceptance criteria

- [ ] The trial's findings are in this doc, with what the fork changes, before anything is taken out.
- [ ] A site upgraded from 0.118.0 draws and saves every page as before, with its `components/data-types/` files as decided, on SQLite and Postgres.
- [ ] A field's settings are changed in a workspace, asked about where they cost content, published and undone, from the back office and with `crombolo types property`; no command is added, and `types new data-type` says what replaces it.
- [ ] Two fields that share a value change together when it is changed, and the publish says how many.
- [ ] A change is taken from a site of 0.118.0 that holds a data type, as decided.
- [ ] No table, route, tree or command has a data type of its own, and `tests/` has a guard that none comes back.
- [ ] The pairs and sequences of `938` change a field's settings where they changed a data type.
- [ ] The release notes say what a developer and an operator do, with the migrations listed.
