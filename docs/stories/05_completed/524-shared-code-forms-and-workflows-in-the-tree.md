# 524 — Shared code, forms and workflows in the tree; the Code tab goes

**Epic:** U — The Components tab · **Priority:** must · **Size:** M
**Depends on:** 522

## Story

As someone working on a site's templates, I want the code that types share in the same
tree as the types, so that I do not change tab to open what a template imports.

## Context

A type's template is on the type (`501`) and a form's on the form (`096`), so the Code
tab lists only shared components, stylesheets and scripts
(`Crombolo.Section.Components`, `Umb.Menu.Templating`). Forms and Workflows are menu
items above Structure's tree (`Umb.Menu.StructureSettings`).

## What to build

- **Shared code is a row of the tree,** holding components (with e-mail designs),
  stylesheets and scripts, each opened where it opens today.
- **Forms is a row,** with its forms and their folders beneath it.
- **Workflows is a row.**
- **The Code tab goes.** Site's tabs are Content, Media, Library, Translation and
  Components. An old Code address opens the same file under Components.
- **Each row is shown to who may open what is under it today:** Shared code to someone
  with Code.
- **The rows in order:** Content types, Forms, Shared code, Media types, Member types,
  Data types, Workflows.

## Decided when planning (2026-12-06)

- **Components is shown as today:** to whoever holds it. Without Code, Content types,
  Forms, Workflows and the type rows are read-only, saying why (as `527` built), and the
  Shared code row is not there; a form's submissions still open. The Code permission
  stays, and is what changes code. Not taken: the tab needing Code as well, and Code and
  Components made one permission, which would grant or take away changing code from
  existing groups.
- **Shared code opens to three rows:** Shared components (with e-mail designs),
  Stylesheets and Scripts, each Umbraco's own tree as the Code tab shows it today, moved
  under one row of ours, so every file opens, is made, renamed and deleted where it is
  now. Not taken: one list of the folders on disk in our own tree, which would rebuild
  each file system's actions, and the three as top-level rows.

## What to build (as decided)

- **The rows,** in order, as items of Components' menu (`Umb.Menu.StructureSettings`):
  Content types, Forms, Shared code, Media types, Member types, Data types, Workflows.
- **Shared code** is a menu item of ours whose children are the partial-view,
  stylesheet and script trees (`Umb.Menu.Templating`'s items), shown with Code
  (`Crombolo.Section.Components`).
- **The Code tab goes:** its section, sidebar and strip item; the strip is Content, Media,
  Library, Translation, Components. `section/content/code/...` opens the same address
  under `section/content/structure/...`, as Settings' old addresses do (story 385).
- **A workspace** holds Components alone where it held Structure and Code (`419`).
- **The documents** naming the Code tab say Components; the group editor keeps Code, the
  permission that changes code.

## Acceptance criteria

- [x] A shared component, a stylesheet and a script are opened, changed and saved from
      the tree.
- [x] A form and a workflow are opened from the tree.
- [x] There is no Code tab, and an old address of a file under it opens that file.
- [x] Someone without Code sees no Shared code row.
- [x] The documents that name the Code tab say Components.
- [x] Someone with Components and not Code sees types, forms and workflows read-only.

## Implementation

- **The rows:** menu-item weights on `Umb.Menu.StructureSettings`: Content types 900,
  Forms 880, Shared code 860, then Umbraco's Media types, Member types and Data types,
  then Workflows.
- **Shared code** (`shared-code.js`, `Crombolo.MenuItem.SharedCode`, shown with
  `Crombolo.Section.Components`): a row of ours drawing `umb-menu` for
  `Umb.Menu.Templating` beneath it, so Shared components, Stylesheets and Scripts are
  Umbraco's own trees. It passes Components' menu expansion (`UMB_MENU_CONTEXT`) to that
  menu: a menu of its own would keep its own, and an opened file's folders closed. It opens
  by itself when the address is one of its files.
- **The Code tab:** gone from the strip (`content-strip-items.js`). The Code section stays
  registered: someone with Code and not Components opens it as their Components
  (`STRUCTURE_ELSE`), its sidebar headed Components; for anyone with Components,
  `section/content/code/...` opens `section/content/structure/...` (`#leaveCode`,
  `settings-section.js`).
- **Along the way:** an unsaved type's editor asked for its files before the workspace knew
  it was new; `type-files-context.js` reads that from the address too. The browser test of
  a view's relative imports named `./pages/everyEditor.tsx`, which moved to
  `content-types/` in 520.
- **Tests:** `tests/content-strip.test.ts`, `tests/dashboard.test.ts`; browser:
  `content-menu` (the rows and their order, the old addresses), `settings`,
  `settings-landing` and `personalised-parts` through `openSharedCode` (`fixtures.ts`).
