# 500 — Types listed by kind, in folders that are the folders on disk

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 497, 498

## Story

As someone organising a site's types, I want them listed by kind and kept in folders I
make, so that the tree I see is how the files are laid out.

## Context

Structure lists document types in one tree, with folders that are a setting in each type's
file, and Code lists templates in a tree of its own. With one template per type the second
tree is not needed.

The design was approved on 2026-12-04.

## The design

```
Pages   Media   Approvals   Structure   Code

PAGE TYPES                    + Folder
  v Blog
      Blog Post
      Blog List
  v Settings
      Site Settings
    Home Page
BLOCK TYPES                   + Folder
  v Heroes
      Hero Block
    Quote Block
COMPOSITIONS                  + Folder
    SEO Fields
```

- **Three kinds at the top:** page types, block types, compositions. Data types, media
  types, forms and workflows stay below them as today.
- **Folders under a kind,** made, renamed and moved by the person, with types loose beside
  them. A folder holds one kind.
- **No tree of templates.** Code keeps a short tree, "Shared components", for what belongs
  to no type: layouts, headers, helpers.

## What to build

- **A folder in the tree is one folder on disk:** making "Blog" under page types makes
  `components/pages/blog/`, which holds its types' definitions and templates together.
- **Moving a type moves both its files** and rewrites the imports that named them.
- **Renaming or deleting a folder** renames or deletes that one folder. A folder with types in it
  is not deleted.
- **Changing a type's kind** is not offered in the tree.
- **In a workspace** the tree lists the site's types and folders and offers no folder and
  no move; in a person's own workspace they are made in Shared, as today. Held in the
  workspace until merged is 505's.

## Decided when planning (2026-12-04)

- **The tree is our own:** the one the plugin draws for forms and workflows
  (`definition-tree.js`), fed by a new endpoint that lists the types by kind with the
  folders read from disk. Umbraco's document-type tree leaves Structure; its trees for
  media, member and data types stay. Create, move, rename and delete for a type are
  ours to offer.
- **A TOML type is listed, not foldered.** The tree's folders are the folders on disk
  and nothing else. A type still in TOML sits loose under its kind and cannot be moved
  into a folder until it is converted (507); its `folder` line is left as written.
- **A TOML type's kind is how it is used.** `is-element` is a block type. Of the rest, a
  type another composes and that has no template is a composition; anything else is a
  page type. Written once, for 507 to choose a folder by.
- **A workspace is read-only here until 505,** as under "What to build".
- **Changing a type's kind is story 510,** not this one.
- **The third kind is "Compositions",** the word the folder, the helper and the type
  editor already use.
- **The line above the Structure trees is removed** ("Content types and data types are
  kept with this site's files…"). The tree offers nothing where nothing can change.

## Found when planning

- **Code has no templates tree to remove.** It went earlier; templates show because the
  Components tree lists all of `components/`. That tree becomes "Shared components" and
  leaves out `pages/`, `blocks/` and `compositions/`.
- **A move leaves the template behind today.** `definitionEdits` moves the definition
  and follows it in other definitions; the template stays and its `./alias.type.ts`
  import breaks. `templateRenameEdits` runs on a rename only.
- **Folders are database rows shared by every kind:** `pages/blog` and `blocks/blog`
  are one root folder "blog", and an empty folder is in no file. With the tree reading
  the disk, the rows stop mattering for these three kinds; the sync still writes them
  until 509.
- **A move writes a template, which is Code's grant.** Someone with Structure and not
  Code is offered nothing that changes a type (the criterion below); the endpoint holds
  them to it and not the tree alone.
- **Folders for real directories exist** for forms and workflows
  (`server/src/definition-folders.ts`, `tree-folders` and `tree-move`).

## Not in this story

- What opens when a type is clicked (501).

## Acceptance criteria

- [x] The tree shows the three kinds, each with its folders and types, and no templates
      tree.
- [x] A folder made in the tree is one folder under `components/`.
- [x] A type moved to a folder has its definition and its template there, pages of that
      type still render, and `types check` passes.
- [x] A type cannot be dropped into a folder of another kind.
- [x] A folder holding types is not deleted.
- [x] On a site where code is locked, and for someone with Structure and without Code, the
      tree lists the types and offers nothing that changes them.
- [x] Shared components are listed in Code, and a type's template is not.
- [x] No text in the tree beyond the names and "+ Folder".

## Built

- **The server** (`packages/server/src/type-tree.ts`, `<backoffice>/crombolo/api/types`):
  the three kinds with their folders, read from disk, and their types; `tree-folders`
  and `tree-move`. A move goes through `file-moves.ts`, which moves the files and
  rewrites every relative import under `components/` and `schema/` that named one or
  that one wrote, inside the import's quotes only. The database's folder then follows
  the file and the schema hash is settled, so a later save writes the type where it is.
  Each file changed is recorded as its author's change.
- **The tree** (`type-tree.js`, `type-tree-model.js`, `types-client.js`), a menu item of
  Structure's in place of Umbraco's, which `content-type-labels.js` takes out.
- **A TOML type's kind** is `kindByUse` in `@crombolo/schema`, for 507 to use.
- **Code** lists "Shared components": the file tree's handlers leave `pages/`, `blocks/`
  and `compositions/` out at the top; they are still read by path.
- **The read-only line** above Structure's trees is gone, with the route that fed it.
- Tests: `tests/type-tree.test.ts`, `tests/type-tree-model.test.ts`; in the browser,
  `content-menu.browser.ts` (the tree, a folder made and deleted, nothing offered).

## Not as planned

- **A folder is named as it is typed.** "Blog" makes `components/pages/Blog/`, not
  `blog/`: the tree shows the disk and nothing else, so there is no second name to keep.
- **A new type is made from the heading,** by an icon beside "+ Folder", for a page type
  or a block type, at the top of its kind. None is made in a folder, and none under
  Compositions: the back office makes only page and block types (a composition is made
  in code, or by 510).
- **"Create → Form" under Content Types went** with Umbraco's tree. Forms has its own.
- **A person's own workspace** changes Shared's folders, as the planning note said; a
  named workspace is refused.
- **Two browser tests in `settings.browser.ts` fail, and did before this story:** "a
  template added to a content type…" and "a new template starts as a TSX view…" make
  template records, which 498 removed. Both screens are 501's to replace.
- **Empty database folders are left behind** by a move; nothing reads them for these
  three kinds now.
