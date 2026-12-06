# 522 — Components: one tree, with content types in one list

**Epic:** U — The Components tab · **Priority:** must · **Size:** L
**Depends on:** 520

## Story

As someone building a site in the back office, I want its types in one short tree that
works like the content tree, so that I find a type without scrolling past three open
lists.

## Context

Structure lists page types, block types and compositions under three upper-case
headings that cannot be closed (`type-tree.js`, story `500`), then Umbraco's folder
nodes for media, member and data types, all open. The screens were drawn on 2026-12-06
(`structure-one-tree.md`, option E).

## What to build

- **The tab is called Components** where it is Structure (decided planning `520`, to match
  the folder that holds all it shows). Its address is unchanged.
- **Content types is one row of the tree,** closed until opened, with a count, in the
  content tree's row style: a chevron, an icon, a name.
- **Page types, block types and compositions are listed together,** by name with the
  kinds mixed, folders last.
- **One icon in front of each name, for its kind:** a page, a block, and the merge icon
  for a composition. A type's own icon is not shown in this tree; the content tree and
  the type's header keep it.
- **An open type says its kind** beside its name.
- **Folders** are made, renamed, deleted and moved into for the one tree, and hold any
  kind.
- **Nothing is open to begin with** beyond what the address names.
- **Media, member and data types stay below as they are** until `525`.
- **The list:** Content types, or a folder of it, chosen in the tree lists its types and
  folders in the main area, as above.

## Decided when planning (2026-12-06)

- **A type's switch stays Design | Source.** The tab is Components, so "Design" no longer
  names two things; it matches a form's Design tab, and "Structure" would clash with the
  Structure box on a type's Settings (`526`).
- **With a row or folder chosen and no item open, the main area lists what it holds:**
  name, kind and folder, in the tree's order; choosing a row opens it. With nothing chosen
  the area is empty. In this story only Content types and its folders list there; media,
  member and data types follow in `525`.

## Acceptance criteria

- [x] The tab reads Components.
- [x] A page type, a block type and a composition in one folder are listed together,
      each with its kind's icon, in name order.
- [x] The tree opens closed, with a count on Content types.
- [x] A folder is made, renamed and deleted, and a type of each kind moved into it.
- [x] Nothing to change is offered where code is locked or without Code.
- [x] Content types or a folder chosen lists its types with name, kind and folder, and a
      row opens its type; with nothing chosen the area is empty.
- [x] A browser test reaches a type through the tree.

## Implementation

- **The tab** reads Components in the strip, the section, its sidebar and the group
  editor; the section keeps its alias, `Crombolo.Section.Structure`, and its addresses.
- **The tree** (`type-tree.js`) is one row, Content types, with its count in the row's
  badge slot. `contentTypeTree` (`type-tree-model.js`) merges the three kinds the server
  lists into one `definitionTree`, each type carrying its kind, so the server's answer is
  unchanged. Rows open with a chevron; choosing Content types or a folder goes to its
  list, and the rows open down to what the address names (`foldersTo`), nothing more.
- **The kind's icon** is `TYPE_KINDS[].icon`; the type's own icon is not drawn here.
- **The menus:** Content types offers New page type, New block type (until `523`) and
  New folder; a folder New folder, Rename and Delete; a type a move to any other folder.
  None where the server answers `editable: false`.
- **The list** is `type-list.js` at `section/content/structure/content-types/<folder>`, a
  prefix route of the section that reads its folder from the address (`folderInHref`):
  every type in the folder and its folders (`typesIn`), with name, kind and folder.
  With nothing chosen the section's start element draws nothing.
- **The kind beside an open type's name** is `type-kind.js`, a `backofficeEntryPoint`,
  which the fork's type header places (fork `080284fa`): the kind the tree lists for its
  key, or for a new type its element flag.
- **The dev site** (`apps/site`) was still in the old layout; `crombolo upgrade
  definitions` moved it, and found that a database from before workspaces has no
  `workspace_file` table, which the command now passes over.
- **Tests:** `tests/type-tree-model.test.ts`; browser: `content-menu.browser.ts` (a type
  reached through the tree, the list, the kind, folders), `settings-landing`,
  `sign-in-dialog`.
