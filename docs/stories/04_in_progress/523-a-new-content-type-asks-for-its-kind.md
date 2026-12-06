# 523 — A new content type asks for its kind

**Epic:** U — The Components tab · **Priority:** must · **Size:** M
**Depends on:** 522

## Story

As someone making a type, I want to be asked what kind it is when I make it, so that I
choose between a page, a block and a composition knowing what each is for.

## Context

Each of the three headings has a "+" of its own today. With one list (`522`) there is
one place to make a type. The choice belongs to this step alone: it is not on a type's
Template tab or any other tab of its editor. Changing a type's kind later is `510`.

## What to build

- **"New content type"** on the Content types row and on a folder.
- **A step that asks for the kind first,** each with its icon and one line:

  | Kind | |
  |---|---|
  | Page | Has an address and a place in the tree |
  | Block | Used inside a page, or in the Library |
  | Composition | Fields shared by other types |

- **Then the type's editor,** new, of that kind, in the folder it was made from.

## Decided when planning (2026-12-06)

- **The step is the back office's create dialog,** as Umbraco's "Create" for a document
  type opens it (its create options, `entity-actions/create/` in the fork): three rows,
  Page, Block and Composition, each with its kind's icon and its line; choosing one opens
  the editor at once, and closing the dialog makes nothing. It is opened by "New content
  type" on the Content types row and on a folder, which take the place of `522`'s "New
  page type" and "New block type". Umbraco's own options for a document type (Document
  Type, Element Type, with template) are not offered.
- **The editor opens new and unsaved, as today;** nothing exists until Save. Not taken:
  the step asking for a name and writing the file first, which would leave a type behind
  an editor closed unsaved.
- **The kind and the folder travel in the create request's body,** from the fork's
  document-type create (`document-type-detail.server.data-source.ts`), read from the
  create address: `crombolo: { kind, folder }`. The server writes the file with that call
  (`pageType`, `blockType`, `composition`) in that folder of `components/content-types/`,
  making the database folder where it is missing, as a folder made in the tree may exist
  only on disk. A create without it behaves as it does now. Not taken: a header added by a
  request interceptor, and a note the server keeps until the key is saved.

## What to build (as decided)

- **The create options** for a content type, in the fork or the plugin: Page, Block,
  Composition, each with its icon (`TYPE_KINDS`) and line, opening
  `…/document-type/create/parent/<parent>/<preset>?folder=<path>`; Composition a preset of
  its own, which starts the editor as a page type would and keeps `isElement` off.
- **The fork's create** sends `crombolo: { kind, folder }` from the address; the server's
  document-type create reads it, and `definitionFileFor` (`definition-edit.ts`) writes the
  kind's call rather than the one `isElement` gives.
- **The tree's menus:** "New content type" on Content types and each folder, where types
  may be made (`creatable`); the per-kind items go.
- **An open new type says its kind** beside its name (`type-kind.js` reads the preset).

## Acceptance criteria

- [ ] New content type asks for the kind before anything else.
- [ ] Each kind makes a type of that kind, in the folder it was made from, and its file
      calls `pageType`, `blockType` or `composition`.
- [ ] Cancelling makes nothing.
- [ ] It is not offered where types cannot be changed.
- [ ] A new type made in a folder that exists only on disk is saved into it.
- [ ] An open new type says the kind chosen.
