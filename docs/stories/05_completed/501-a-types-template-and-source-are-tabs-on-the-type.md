# 501 — A type's template and source are tabs on the type

**Epic:** T — Types and templates · **Priority:** should · **Size:** XL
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

## Decided when planning (2026-12-04)

- **Two tabs added to Umbraco's type editor,** Template and Source; its Templates tab
  goes, and its Save is replaced by our own action, as members-source does for member
  groups. Design, Structure and Settings stay Umbraco's.
- **Read-only is added to the type editor in the fork,** as content editors have it:
  fields shown disabled, panels still open to look at, no add, drag or delete. Inside
  this story, not one of its own.
- **In a workspace** the Template tab shows and saves the workspace's copy. A type
  written in TypeScript opens read-only there until 505; one in TOML is editable as
  today.
- **The underline is TypeScript's,** worded by us. The editor is given what a typed
  template needs to resolve (the definition helpers, the site's data types), so the
  editor and `types check` agree; the one error a wrong alias gives is reworded as
  "Blog Post has no property 'subtitle'." A template not typed from its type's file
  gets no underline.
- **Save is refused only for a template that does not compile,** checked on the
  server for Shared as for a workspace, with its line shown. A type error is
  underlined and saves.
- **Preview saves, then opens a page of the type** in the site's preview: the one last
  previewed from this type in this browser, else its most recently edited page, with a
  short list of recent pages beside it to pick another. Not shown for a block type or
  a type with no page.

## Found when planning

- **The type editor has no read-only state,** and its save catches a refusal and only
  logs it: the screen says nothing.
- **A template that does not compile saves in Shared;** only a workspace refuses it.
- **No route reads or writes a block's template or a definition's text,** and the back
  office's new template is not what `components new` writes.
- **The code editor takes its file from the address,** so in a tab it must be told the
  file, and it lacks `@crombolo/crombolo/schema` and the site's data types.
- **Type writes need Structure today;** they come to need Code.

## Built in slices, each with the full suites green before the next

1. **Server:** a type's template and definition read and saved by its key, blocks
   included; the compile check in Shared; type writes need Code; "New template" writes
   `viewScaffold` or `blockScaffold`; Source's save checked against the form with its
   line.
2. **Read-only** in the fork's type editor, and Save hidden where nothing can change.
3. **The tabs and Save:** Template, Source, the empty state, one Save for both files.
4. **The rest:** the properties panel, the reworded underline, the editor's types,
   Preview, and the page's Info.

## Built (2026-12-05)

- **Server** (`packages/server/src/type-files.ts`): `<backoffice>/crombolo/api/types/<key>/`
  `files`, `template`, `template/check`, `template/new` and `source`; `media/`, `member/`
  or `data/` before the key for the other definitions, which have `files` and `source`.
  `files` answers the template and its path, the definition's text, the type's
  properties (compositions' included, each with its data type's name), a page type's
  five most recently edited pages, and what may be changed. A new template is
  `viewScaffold` or `blockScaffold`, typed from the type's file where it is one. Shared's
  components port refuses a file that does not compile (`compilingFilePort`). Type
  writes need Structure and Code. A TOML type another composes is a page type while it
  has a template.
- **Fork:** two commits, "a content type opens read-only" (a `readOnlyGuard` on the type
  workspaces; the header, design editor, Structure and Settings follow it) and "a page's
  template is its type's" (`pickTemplate` replaced by `typeTemplateHref`: Info names the
  template and offers "Edit template").
- **Plugin** (`type-tabs.js` and the `type-*.js` it names): the files context, which
  also sets the read-only rule; Template and Source views; one Save in place of
  Umbraco's, for page and block types and for media, member and data types; Preview with
  its menu of recent pages; the Properties panel; the underline reworded where
  TypeScript sets it (`propertyMissing`, tested against `tsc`'s own message). The
  editor's types carry `@crombolo/crombolo/schema`.
- **Removed:** Umbraco's Templates view on a type, the page's template picker
  (`template-picker*.js`) and `<backoffice>/crombolo/api/templates`, which only it read.
- **Tests:** `tests/type-files.test.ts`, `tests/editor-types.test.ts` (a typed template
  checked by `tsc` against the editor's types), `tests/browser/type-tabs.browser.ts`
  (eleven cases: the tabs, a refused template, the empty state, Source, Structure
  without Code, the panel, the underline, Preview, a block's none, Info, a data type's
  Source). Checked by eye in light and dark.

## Not as planned

- **Source is read-only in any workspace,** a TOML type's too: a definition is
  Shared's, and the database follows what is saved.
- **A save from Source while Design has changes is refused,** "Design has changes of
  its own. Save them or undo them first.", rather than one overwriting the other.
- **Found, not fixed:** every code editor, the Code section's included, stays light in
  the dark theme: the fork's code editor knows only Umbraco's own dark theme's name.
  Older than this story; worth a story of its own.

## Not in this story

- The tree (500).
- Forms' and workflows' own files (503); they get Source once those exist.

## Acceptance criteria

- [x] A page type and a block type open with the five tabs; a composition has no Template.
- [x] Template shows the type's one file in an editor that fills the tab, with only
      "Preview" and "Save" below.
- [x] A property the type lacks is underlined, with the reason on hover.
- [x] The properties panel is closed on opening, opens from its rail, and choosing a
      property writes it at the cursor.
- [x] A type with no template shows "No template created", its one line and "New
      template"; pressing it makes the file and shows the editor.
- [x] Saving with an error in the template saves neither the template nor the type.
- [x] Source shows the definition file; a comment written there is still there after a
      save from Design.
- [x] A save from Source outside the form is refused with its line.
- [x] Someone with Structure and without Code sees page and block types in the tree, opens
      one with every tab read-only, and sees no Save.
- [x] On a site with its code locked, a type opens read-only.
- [x] A page's Info names its type's template and offers nothing to choose.
- [x] `tests/backoffice-dialogs.test.ts` still passes: no native dialogs.
- [x] Shown working in the back office, light and dark.
