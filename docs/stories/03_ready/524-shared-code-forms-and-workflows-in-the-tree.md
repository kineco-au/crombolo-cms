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

## To decide when planning

- Whether the tab is shown to someone without Code, now that all it holds is code (`527`),
  and what they can do there.

## Acceptance criteria

- [ ] A shared component, a stylesheet and a script are opened, changed and saved from
      the tree.
- [ ] A form and a workflow are opened from the tree.
- [ ] There is no Code tab, and an old address of a file under it opens that file.
- [ ] Someone without Code sees no Shared code row.
- [ ] The documents that name the Code tab say Components.
