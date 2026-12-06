# 520 — Content types in one folder tree

**Epic:** U — The Components tab · **Priority:** must · **Size:** L
**Depends on:** —

## Story

As someone building a site, I want page types, block types and compositions kept in one
tree of folders, so that a folder holds what belongs together whatever its kind, and the
back office can list them as one thing.

## Context

From the proposal `structure-one-tree.md`, decided 2026-12-06. Today the folder says the
kind: `components/pages/`, `components/blocks/` and `components/compositions/`, each with
folders of its own, and the call in a definition (`pageType`, `blockType`, `composition`)
must agree with the folder (`docs/schema-as-code.md`, "Definitions"). This replaces that
rule, decided 2026-12-04 in `types-and-templates.md`: the file says the kind, and the
folder no longer does.

The kind is read from the folder in three places: reading a definition (`locate.ts`,
`definition.ts`, `type-kind.ts`), finding a template (`templates.ts`, `TEMPLATE_DIRS`),
and finding a block's component (`blocks.ts`, `renderer.ts`). An extension offers its
templates by the same folders (`created-extension.ts`, `extension-components.ts`,
`extension-root.ts`). Around 560 files in `tests/`, `docs/` and `sites/` name them.

## Decided when planning (2026-12-06)

- **The folder is `components/content-types/`,** matching the tree's "Content types" and
  `data-types/`, `media-types/` and `member-types/`.
- **Two stories, one release.** Data, media and member types, forms and workflows move
  into `components/` in `527`. Both ship in the same release, with `521`, so a site
  converts once. No release is cut between them.
- **A hard cut-over.** No release reads the old layout. A site in it is refused at start
  until `521` has converted it; a bundle, change or extension in it is refused, naming the
  files, until it is made again.
- **Definitions keep `.type.ts`.**

```
components/content-types/blog/blogPost.type.ts     a page type, in the folder "blog"
components/content-types/blog/blogPost.tsx
components/content-types/heroBlock.type.ts         a block type
components/content-types/heroBlock.tsx
components/content-types/seoFields.type.ts         a composition
components/forms/contact.tsx
components/shared/layout.tsx
```

## What to build

- **One folder of content types,** read at any depth. A definition's kind is its call;
  the check that the call agrees with the folder goes. A type written for the first time
  takes its call from its use, as `kindByUse` gives its folder today.
- **A template is the file of its type's name** under `content-types/`, in any folder,
  as a page type's is under `pages/` today. Its kind is its type's.
- **A block's component** is found the same way, and no longer under
  `components/blocks/`. `<Blocks components={ … } />` is unchanged.
- **A `.tsx` whose name is no type** is not a template. `components check` names it, as it
  names a block component with no block type today.
- **A folder is still one folder on disk,** and may hold any of the three kinds.
- **Shared code** is what `components/` holds outside `content-types/` and `forms/` (and
  `527`'s folders).
- **An extension** offers a type's template by the type's name, from `content-types/`.
- **Everything that names the three folders follows:** `types new`, `components new`,
  the scaffolds, a save from the back office, a move and its rewritten imports
  (`file-moves.ts`), the editor's libraries, the bundle build, `types check`, a
  workspace's copy, changes and bundles.
- **The sites in `sites/`** and the templates `crombolo init` writes are in the new
  layout.
- **The back office's tree keeps its three headings** until `522`, listing each kind
  from the one folder.

## Acceptance criteria

- [ ] A page type, a block type and a composition in one folder are read, saved from the
      back office and moved, and `types check` passes.
- [ ] A page and a block are drawn by the template of their type's name, in any folder.
- [ ] `types new` writes each kind into `components/content-types/`.
- [ ] A definition whose call is no kind is refused, naming the file.
- [ ] A `.tsx` under `content-types/` named for no type is named by `components check`.
- [ ] An extension's page and block templates are found from `content-types/`.
- [ ] Every site in `sites/` starts and builds in the new layout.
- [ ] `docs/schema-as-code.md`, `docs/writing-components.md` and `docs/extensions.md`
      describe the layout.
