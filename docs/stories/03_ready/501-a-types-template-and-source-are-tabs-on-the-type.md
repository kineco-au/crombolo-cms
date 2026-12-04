# 501 — A type's template and source are tabs on the type

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 497, 498, 499, 500

## Story

As someone building a site in the back office, I want a type's template and its definition
file opened as tabs on the type, so that I change what a page holds and how it is drawn in
one place.

## Context

A type is edited in Structure and its template in Code, two trees and two screens for one
thing. The code editors are Monaco, coloured as story 455 left them.

The design was approved on 2026-12-04. Text on these screens is kept to what is listed
here: no headings, paths, hints or reminders around the editors.

## The design

**A type's tabs:** Design, Structure, Settings, Template, Source. A block type has
Template; a composition does not.

**Template**

```
Blog Post  blogPost                                      Page type
Design   Structure   Settings   [Template]   Source
+----------------------------------------------------+-----+---+
|  1  import type { PageProps } from '...'           | map | P |
|  2  import type { blogPost } from '...'            |     | r |
|  ...                                               |     | o |
| 13      <p>{model.text('subtitle')}</p>            |     | p |
|                 ~~~~~~~~~~                         |     | s |
+----------------------------------------------------+-----+---+
                                            [ Preview ] [ Save ]
```

- **The editor fills the tab,** as a code editor's window does, with line numbers and a
  minimap. Nothing is written around it.
- **A property the type does not have** is underlined in the code, with the reason on
  hover: "Blog Post has no property 'subtitle'."
- **A panel on the right, closed until asked for.** Closed, it is a narrow rail labelled
  "Properties". Open, it has a "Find…" box and lists the type's properties, each with its
  kind, those of its compositions included. Choosing one writes it into the code at the
  cursor.
- **One bar under the editor:** "Preview" and "Save".

**A type with no template**

- A heading, "No template created"; one line under it, "Create the markup template for
  this type."; one button, "New template".

**Source**

- The definition file's text in the same full-size editor, with "Save" in the bar under
  it. Nothing else.

**A page's Info**

- The Template row names the type's template, with "Edit template" for those who may edit
  code. No "Choose".

## What to build

- **The tabs,** on page types and block types, replacing the Templates view that lists a
  type's allowed templates.
- **One Save for the type and its template.** A template with an error is not saved, and
  neither is the type with it.
- **"New template"** writes what `crombolo components new` writes and opens it.
- **Source and Design edit the same file.** A save from Source outside the form is refused
  with its line, shown in the editor.
- **Every tab of a type needs the right to edit code** (the Code grant; decided
  2026-12-04), Design included. Without it, and wherever code is locked (391, 388), the
  type opens read-only. Someone with Structure and without Code still sees page and block
  types and opens them, and cannot change them (decided 2026-12-04).
- **In a workspace,** the tabs show the workspace's copy (376).
- **The page's template picker goes** (`template-picker.js` and its panel), and "Edit
  template" opens the type's Template tab.
- **Data, media and member types, forms and workflows** get Source.

## To decide when planning

- **How the plugin hooks the type editor,** and how story 455's editor is mounted in a
  tab. That decides the size of this story.
- **Where Preview goes** when a type has many pages.

## Not in this story

- The tree (500).
- Forms' and workflows' own files (503); they get Source once those exist.

## Acceptance criteria

- [ ] A page type and a block type open with the five tabs; a composition has no Template.
- [ ] Template shows the type's one file in an editor that fills the tab, with only
      "Preview" and "Save" below.
- [ ] A property the type lacks is underlined, with the reason on hover.
- [ ] The properties panel is closed on opening, opens from its rail, and choosing a
      property writes it at the cursor.
- [ ] A type with no template shows "No template created", its one line and "New
      template"; pressing it makes the file and shows the editor.
- [ ] Saving with an error in the template saves neither the template nor the type.
- [ ] Source shows the definition file; a comment written there is still there after a
      save from Design.
- [ ] A save from Source outside the form is refused with its line.
- [ ] Someone with Structure and without Code sees page and block types in the tree, opens
      one with every tab read-only, and sees no Save.
- [ ] On a site with its code locked, a type opens read-only.
- [ ] A page's Info names its type's template and offers nothing to choose.
- [ ] `tests/backoffice-dialogs.test.ts` still passes: no native dialogs.
- [ ] Shown working in the back office, light and dark.
