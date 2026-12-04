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
- **In a workspace,** these are the workspace's until merged, as other changes to types
  are.

## To decide when planning

- **Changing a type's kind** from the back office, later, or only ever by moving the file.
- **The name of the third kind:** "Compositions", or one for everything that is neither a
  page nor a block.

## Not in this story

- What opens when a type is clicked (501).

## Acceptance criteria

- [ ] The tree shows the three kinds, each with its folders and types, and no templates
      tree.
- [ ] A folder made in the tree is one folder under `components/`.
- [ ] A type moved to a folder has its definition and its template there, pages of that
      type still render, and `types check` passes.
- [ ] A type cannot be dropped into a folder of another kind.
- [ ] A folder holding types is not deleted.
- [ ] On a site where code is locked, and for someone with Structure and without Code, the
      tree lists the types and offers nothing that changes them.
- [ ] Shared components are listed in Code, and a type's template is not.
- [ ] No text in the tree beyond the names and "+ Folder".
