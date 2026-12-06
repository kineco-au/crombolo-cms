# Design: one tree in place of Structure and Code, with content types in one list

**Status:** accepted 2026-12-06, as stories `520`–`527` (Epic U) · **Date:** 2026-12-06

Make Structure one tree in the content tree's style, called Design, list page types, block types and
compositions together as "Content types" with an icon for each one's kind, and move
what is left of Code into that tree, so the Code tab goes.

Changed 2026-12-06, planning `520`: the tab is **Components**, not Design; content types
are kept in `components/content-types/`; and data, media and member types, forms and
workflows move from `schema/` into `components/`, as code (story `527`). The release is a
hard cut-over.

The work is in the stories from here on; where a story and this document differ, the
story is right. What was still open is in the stories, under "To decide when planning".

The screens were drawn on 2026-12-06 as five options beside the two sidebars as they
are. This is option E as it was left after review; the others are under "Alternatives
considered".

## The problem

Structure and Code are two tabs under Site, each with a tree of its own.

### Structure's tree is long, and in two styles

- **Three headed lists, then folders.** Page types, block types and compositions are
  each a list under an upper-case heading with its own "+" and "+ Folder"
  (`type-tree.js`, story 500). Below them, media types, member types and data types
  are folder nodes of Umbraco's.
- **Everything is open.** The headed lists cannot be closed, and the folder nodes
  start open, so on the demo site the tree runs past the screen before a type is
  chosen.
- **Unlike the content tree.** Content is a plain tree of rows with chevrons. Nothing
  in it looks like Structure's headings, so the two tabs beside each other read as
  two products.

### Code holds only what is left over

- **A type's template is on the type** (story 501), and a form's on the form (story
  096). Code lists "Shared components" (`components/` without `pages/`, `blocks/` and
  `compositions/`), stylesheets and scripts.
- **So the code is in two places:** a type's on its Template tab in Structure, and
  what types share in another tab. Someone following an import from a template to
  `shared/layout.tsx` changes tab to open it.

### Three kinds that are one thing underneath

Page types, block types and compositions share one table, one alias space and one
editor (`docs/schema-as-code.md`, "An element type"). The kind decides what a type
may do: a page type has an address and a place in the tree, a block type is used
inside a page or in the Library, a composition is only fields other types take. The
kind has to be known, but nothing requires three sections to show it.

## The proposal

### One tree, in the content tree's style

Structure's sidebar is one tree of rows with chevrons, closed until opened, each
top-level row with a count:

```
▾ Content types      25
    Article               (page)
    Card                  (block)
    Columns               (block)
    Contact Page          (page)
    Home Page             (page)
    Quote                 (block)
    Search & sharing      (composition)
  ▸ Campaigns         7
▸ Forms               3
▸ Shared code         9
▸ Media types         8
▸ Member types        2
▸ Data types         31
▸ Workflows           2
```

- **No headings and no divider.** Media, member and data types follow Shared code as
  ordinary rows.
- **Nothing is open to begin with** beyond what the address names, as in Content.

### Content types in one list

- **Page types, block types and compositions together,** by name with the kinds mixed
  (decided 2026-12-06), folders last.
- **One icon per row, in front of the name, for the kind:** a page, a block, and for
  a composition the merge icon.
- **A type's own icon is not shown here.** It stays what the content tree shows for
  pages of that type, and what the type's editor shows in its header.
- **No filter.** The list is narrowed by its folders.
- **An open type says its kind** beside its name.

### Making a content type asks for its kind

"New content type", from the Content types row, opens a step of its own that asks for
the kind before anything else, each with a line on what it is for:

| Kind | |
|---|---|
| Page | Has an address and a place in the tree |
| Block | Used inside a page, or in the Library |
| Composition | Fields shared by other types |

The choice is made there and nowhere else: it is not part of a type's Template tab or
any other tab of the editor. Changing an existing type's kind stays story `510`.

### Shared code is a row of this tree

- **Shared code** holds what Code lists today: components (with e-mail designs),
  stylesheets and scripts.
- **The Code tab goes.**
- **Who sees it is unchanged:** the Shared code row is there for someone with Code,
  as the tab is today.

### The tab is called Design

Decided 2026-12-06. The tab holds code, forms and workflows as well as types, which
"Structure" does not say.

- **Site's tabs** are Content, Media, Library, Translation and Design.
- **The switch on a type's Content tab is Structure | Source,** where it is
  Design | Source today (`type-content-view.js`), so "Design" names one thing. The
  designer it shows is unchanged.

A form's editor keeps its Design tab, inside a tab now called Design; whether to
rename it is open (below).

### A type's Structure tab goes, and its settings are under Settings

Decided 2026-12-06. A page or block type's editor has Content, Template and Settings.
What the Structure tab held moves to Settings, each group in a box of its own, so a
type's Settings reads:

| Box | Holds | Today on |
|---|---|---|
| Structure | Allow at root, allow in the Library, allowed child types | Structure |
| Presentation | Collection | Structure |
| Data variations | Vary by language, vary by segment | Settings |
| History cleanup | | Settings |

- **Nothing argued for keeping the tab.** It holds four settings in two boxes, a
  block type can change only one of them, and "Structure" on a tab beside a
  Structure | Source switch would mean two things on one screen.
- **A box with nothing a kind can change is not shown,** so a block type's Settings
  has no Presentation box.
- **A media type's Structure tab** moves the same way.
- **"Is an element type" goes from Settings,** since the kind is chosen when the type
  is made, and changed by story `510`.

### Forms and workflows

Forms is a row with its forms and their folders beneath it, as the Forms tree has
them now. Workflows is a row of this tree too (decided 2026-12-06), in place of its
menu item.

### One folder tree on disk for content types

Decided 2026-12-06: the files are reworked to match the tree. Page types, block types
and compositions share one tree of folders, and a folder may hold any of them.

- **The file says the kind, and the folder no longer does.** A definition already
  calls `pageType`, `blockType` or `composition`; today that call must agree with
  `components/pages/`, `blocks/` or `compositions/`. This replaces "the folder says
  the kind", decided 2026-12-04 (`types-and-templates.md`).
- **A folder in the tree is still one folder on disk.**
- **A template is still the file beside its definition,** of the same name.
- **An existing site is converted,** by the command line, as 0.93 converted
  definitions (story 507): files moved, and the imports that name them rewritten as
  a move in the back office rewrites them (`file-moves.ts`).

What the one folder is called, and where shared code sits beside it, is open (below).

## Alternatives considered

- **A · One tree, three kinds kept apart.** As above, but Pages, Blocks and
  Compositions are three top-level rows. The kind needs no icon, and folders stay as
  they are on disk. Not taken because it keeps three places for what is edited as
  one thing; it is the fallback if the folder question below has no good answer.
- **B · Pick a kind, see a list.** The sidebar is eight fixed rows and the main area
  lists the chosen kind as a table with Find. The sidebar never grows and a table
  says more per type, but a type is one more click away and it is a second way of
  getting about, beside the content tree's.
- **C · The site's own folders.** The tree is the project as it is on disk
  (`components/`, `schema/`, `css/`, `scripts/`). Exact for a developer, and file
  names in the back office for everyone else.
- **D · Five rows, the rest in Settings.** Media, member and data types move under
  the cog. Not taken: those types are a workspace's own (story 376,
  `docs/workspaces.md`), and Settings is the site's, so they would be changed in a
  place that does not follow the workspace.

## Pros and cons

**For**

- One tree, shorter than today's at rest: seven rows.
- Structure and Content look and work alike.
- Code is found with the types that use it, and one tab goes.
- Three kinds read as one thing with three uses, which is what they are.

**Against**

- **A mixed list leans on the icon.** Article, Card, Columns, Contact Page in one run
  are told apart only by it; today's headings do that for nothing.
- **Every site's files move.** One folder tree for content types means a conversion
  for each existing site, and a release that reads only the new layout or both.
- **A type's own icon is no longer seen in Structure's tree,** so a type cannot be
  picked out there by it.
- **Addresses change.** `/section/content/code` goes, and anything that links to it
  is rewritten.

## Recommendation

Build it as proposed. The folder question, which this waited on, was answered on
2026-12-06: the files are reworked.

## Decided

- **2026-12-06: folders.** One folder tree on disk for all three kinds, the kind said
  by the file. Not taken: showing same-named folders of the three kinds as one, and
  showing each folder with its kind.
- **2026-12-06: workflows** are a row of this tree.
- **2026-12-06: types are listed by name,** kinds mixed.
- **2026-12-06: the tab is Design,** and a type's switch Structure | Source.
- **2026-12-06: a type has no Structure tab;** its settings are boxes on Settings.

## Open decisions

1. **The layout on disk.** What the one folder of content types is called, whether
   `components/shared/` and `components/forms/` stay where they are, and whether one
   release reads both layouts.
2. **A form's Design tab,** inside a tab now called Design: kept, or renamed.
3. **What the main area shows with nothing chosen.** Today a line of text; it could
   be the list of the open row.

## Outline of the work

- **The tree.** `type-tree.js` and `type-tree-model.js` draw one tree for every row:
  content types from `<backoffice>/crombolo/api/types` (`type-tree.ts`), which
  answers one list with each type's kind, and forms, shared code, media, member and
  data types beneath their rows. Umbraco's folder nodes for the last three are
  replaced by rows of the same tree.
- **Kind icons** in the tree and beside an open type's name; the type's own icon
  taken out of the tree.
- **New content type.** One step that asks for the kind, then the name, in place of
  the three "+" buttons.
- **The files.** Definitions and templates read from one folder tree, the kind from
  the definition's call; the check that the call agrees with the folder goes.
  `types new`, `components new`, the scaffolds, the editor's libraries, the bundle
  build and every site in `sites/` follow.
- **The conversion,** a command that moves an existing site's files and rewrites
  their imports, and a refusal at start for a site still in the old layout.
- **Folders:** making, renaming, deleting and moving, for one tree and no longer per
  kind.
- **Shared code.** The components, stylesheets and scripts trees move under one row;
  `Crombolo.Section.Components` and its sidebar menu (`Umb.Menu.Templating`) go, and
  the old addresses answer with the new ones.
- **Forms and Workflows** out of `Umb.Menu.StructureSettings`' menu items and into
  the tree.
- **Permissions.** Each row is shown to who may open what is under it today.
- **A type's Settings.** The Structure views of page, block and media types taken
  out, and their boxes drawn on Settings (in the back-office fork, where both views
  are), with the boxes a kind cannot use left out.
- **Names.** The section's label, and the switch's two in `type-content-view.js`,
  with the tests and release note that name them.
- **Documents:** `schema-as-code.md` ("Listed by kind"), `writing-components.md`,
  `forms.md`, and the release notes.
- **Tests:** the tree's model, the types answer, and the browser tests that reach a
  type, a form or a shared component by the old trees.
