# 525 — Media, member and data types as rows of the tree

**Epic:** U — The Components tab · **Priority:** should · **Size:** M
**Depends on:** 522, 523, 527

## Story

As someone building a site, I want media types, member types and data types to look and
work like the rest of the tree, so that the tab is one tree and not two.

## Context

Below the plugin's own tree, Structure shows Umbraco's folder nodes for media types,
member types and data types, open, in another style. `522` leaves them as they are.
They are a workspace's own, as content types are (story `376`), so they stay in this
tab and do not move to Settings. After `527` they are kept in `components/`.

## What to build

- **Three rows of the same tree:** Media types, Member types, Data types, closed until
  opened, each with a count, with their folders.
- **No headings and no divider** between them and the rows above.
- **Making, renaming, deleting and moving** as each offers today.
- **Umbraco's three trees are taken out** of the tab.

## Decided when planning (2026-12-06)

- **Data, media and member types stay a workspace's own** (`376`), in this tab. Asked
  again while planning: a workspace's new block type is added to a block list, a picker
  allows a new type, a dropdown gains the options a new property needs, and all of these
  are data type changes that belong with the types they serve. Shared alone, a Shared data
  type would name a block type only the workspace has. Settings is outside what a
  workspace holds, so they do not move there.
- **What ships sits in a last folder of each row, Built in,** closed until opened: the
  built-in data types (42) and media types (Folder, Image, File). It is not a folder on
  disk, so it is not renamed, deleted or moved into, and nothing in it moves. Not taken:
  the built-ins mixed in by name, which buries the site's own few, and not listing them.
- **A type made from a folder is saved into it** as `523` decided for content types: the
  fork's create for media, member and data types sends `crombolo: { folder }` from the
  create address, and the server writes the file there, making the database folder where
  it is missing. Not taken: making it at the top and moving it, and keeping a database
  folder for every folder on disk.
- **In a workspace, what it has made or changed is marked** in these rows, with the mark
  its other changed items carry (`crombolo-item-marks`), and in Content types too, so it
  is plain what will merge.

## What to build (as decided)

- **Three rows of our tree,** Media types, Member types and Data types, closed until
  opened, each with a count: the site's own by name with their folders on disk
  (`components/media-types/`, `member-types/`, `data-types/`), folders last, then Built in.
  Fed by the types list (`type-tree.ts`) or one beside it, and in a workspace by its own
  copy, as Content types is.
- **Their menus:** New, New folder, Rename and Delete on the row and its folders; a type's
  move to another folder, as `522`'s; where the code may change, and not Built in.
- **The create's folder** for these kinds, on `523`'s field.
- **Umbraco's three trees taken out** of the tab, and no heading or divider between rows.
- **The marks** on a workspace's own types and data types, in every row of types.

## Acceptance criteria

- [x] The tab's sidebar is one tree, closed at rest, of seven rows.
- [x] A media type, a member type and a data type are opened, made and deleted from it.
- [x] A data type's folders are shown, and a data type moved between them.
- [x] In a workspace the rows list the workspace's own.
- [x] The built-ins are in a Built in folder, last, and nothing in it moves.
- [x] A type made from a folder is saved into it.
- [x] In a workspace, its own changed types and data types are marked.

## Implementation

- **The server:** `definitionRows` (`type-tree.ts`) answers each row with the types list
  as `rows`: a media type, member type or data type whose file is under its kind's
  directory of `components/` is the site's, in the folder its file is in; the rest ship
  (`builtIns`). `tree-folders` takes the row's kind (`media`, `member`, `data`) for its
  directory, `renameTypeFolder` moves a row's folder through `moveFiles` so imports
  follow, and `moveRowType` moves one file (`tree-move` with `of`). `settle` puts each
  moved type in the database folder its file is in (`moveRowItem`).
- **A new one in a folder:** the fork's media-type, member-type and data-type creates send
  `crombolo: { folder }` from `?folder=` (fork `209f9729`); the media and member type
  create already read it through `newTypePlace` (523), and the data type's save now does,
  moving it into the folder and writing its file there (`inFolder`).
- **The back office:** `definition-type-tree.js`, registered as Media types (800), Member
  types (700) and Data types (600) on `Umb.Menu.StructureSettings`; Umbraco's three menu
  items are unregistered in `content-type-labels.js`. Built in is a closed folder last in
  each row with no menu. A new type keeps `?folder=` in the address it pushes.
- **Marks:** every row's items, Content types' included, carry `crombolo-item-marks` by
  key, as Umbraco's trees did.
- **Tests:** `tests/type-tree-rows.test.ts`, `tests/type-tree-model.test.ts`, the browser
  test "media, member and data types are rows" and the rows' order in `content-menu`.
  `tests/type-tree.test.ts` refused a `media` folder kind, which this story allows.
