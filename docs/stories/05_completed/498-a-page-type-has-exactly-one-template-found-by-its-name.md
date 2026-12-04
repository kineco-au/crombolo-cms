# 498 — A page type has exactly one template, found by its name

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496

## Story

As someone building a site, I want a page type drawn by the template of the same name, so
that there is no list of templates to keep, no default to set, and nothing for an editor
to pick wrongly.

## Context

A page type lists the templates it allows and names a default, and each page stores the
one it uses. No type in this repository allows two (42 page types, counted 2026-12-02).
Blocks already work by name: `components/blocks/<alias>.tsx`.

Decided 2026-12-04: strictly one template per type. No type names another's template.

## What to build

- **Lookup by name, in the same folder.** `components/pages/blog/blogPost.ts` is drawn by
  `blogPost.tsx` beside it. Blocks the same, under `blocks/`.
- **`components` and `defaultComponent` go,** and nothing replaces them.
- **A type with no template file has no page of its own** (settings, a folder), and says
  nothing about it (decided 2026-12-04, with 496). A misnamed template file therefore
  looks the same; the back office's Template tab shows "No template created" for it.
- **Types that look alike** each have a short template that renders one shared component.
- **A page's stored template is no longer read.** Rendering asks the type.
- **The Management API still takes `template: { id }`** on a save, since the back office's
  client sends it, and does not keep it. A page is answered with its type's.
- **A renamed type's template is renamed with it.**
- **`crombolo components new`** makes the template for a type, in its place.
- **Extensions:** an extension's type is drawn by the extension's template of the same
  name.
- **The Management API's template routes** (`POST`, `PUT`, `DELETE template`), from story
  495, which this supersedes: with no record for a type to name, they write the type's
  template file. They take the workspace header as other file writes do, and on a site
  requiring workspaces they are refused with none named, `mine` included. Today they are
  refused in a workspace, go to Shared under `mine`, and land in Shared unrecorded with no
  header.

## Decided when planning (2026-12-04)

- **TOML is refused too.** A TOML type file naming `components` or `default-component`
  fails to load, as a TypeScript one does. Every fixture, site, CLI template and
  extension type in the repository loses the two lines in this story.
- **An extension's type is drawn by the extension's component of the type's name, and a
  site file wins.** The site's `components/pages/<folder>/<alias>.tsx` for that type
  replaces the extension's. `crombolo extension check` refuses a page type with no
  component of its name. The old override place, `components/<id>/<name>.tsx`, goes.
- **No template: a plain 404, and out of the sitemap, as today.** The page keeps its
  path, its place in navigation and its Delivery API answer. The checks skip it.
- **The Management API answers templates from the types; no records are kept.** One
  template per page type with a file, its id derived from the type's key. A type answers
  it as its only allowed and its default template; a page answers its type's. Nothing
  reads or writes the `template` and type-to-template tables, and the sync makes no
  rows; 509 drops them. `POST`, `PUT` and `DELETE template` write the file of the page
  type the template's alias names, refused when there is none, through the
  workspace-aware components file writer, so each is recorded as a change.
- **Only `<alias>.tsx` beside the definition.** The folder form (`<alias>/page.tsx`,
  story 206) is withdrawn for page templates; those in the repository are moved, and
  `components new --folder` no longer makes one for a page type.

Found when planning:

- The Delivery API exposes no template, so nothing changes there.
- A TOML type has no file beside a template: it is drawn by
  `components/pages/<its folder>/<alias>.tsx`.
- A block's component is found by a single name today; a block defined in a sub-folder
  needs the same alias-to-file map a page uses.
- `apps/site` and the CLI's basic template keep templates at `components/<alias>.tsx`,
  seven types of `sites/harbourstone-spa` share `pages/appPage`, and the demo's
  `landingPage` uses `pages/homePage`: each is moved or given a short template of its own.
- Bundles and changes stop writing a page's template and ignore one they are given;
  what they carry instead is 505.

## Not in this story

- Typing the template from its type (499).
- The back office's screens (500, 501).
- What bundles and changes carry (505), and dropping the column (509).

## Acceptance criteria

- [x] A page renders with the template of its type's name, sub-folder included, and with
      no template setting anywhere.
- [x] A type file that still says `components` or `defaultComponent` is refused, named.
- [x] A page type with no template file loads without a finding, and a page of it has no
      address of its own.
- [x] A page whose stored template names another component renders with its type's.
- [x] A save through the Management API carrying a template succeeds, and the page reads
      back with its type's.
- [x] Renaming a type renames its template file.
- [x] An extension's page type renders with the extension's template.
- [x] On a site requiring workspaces, a template written through the Management API with
      no workspace named is refused and nothing is written; with one named it is that
      workspace's until merged, and the merged change lists it and is not of kind
      `outside`.
- [x] `docs/rendering.md` and `docs/writing-components.md` describe the rule.

## Built

- **The lookup** (`packages/render/src/templates.ts`): `templatesIn(componentsDir, kind)`
  maps a type alias to the file of its name anywhere under `pages/` (or `blocks/`).
  `Renderer.templateOf(type)` asks it, then the extensions
  (`extensionComponents.pageAlias`), so a site file wins.
- **The settings are gone** from the schema model, the type aggregate, the page aggregate
  and the published model. A TOML type naming `components` or `default-component` is a
  problem at parse; a TypeScript one is refused by its reader. 207 fixture, site and
  template files lost the lines.
- **Nothing is stored.** A save writes no `template_id`; the sync and the type repository
  no longer touch `template` or `content_type_template`. `typeTemplateKey(typeKey)`
  (`packages/core/src/keys.ts`) is the id the Management API answers.
- **The template routes** (`packages/server/src/adapters/type-templates.ts`) list one
  template per page type with a file and write through the components file writer, in the
  workspace the request names.
- **A rename** (`packages/server/src/type-template-rename.ts`) moves the template and
  keeps the name it imports its definition under, from the back office and
  `crombolo types rename`.
- **No template** is answered as any address with nothing at it: the site's not-found
  page, where it has one.
- **The command line:** the `--view` flags are gone; `types new` and `components new
  <page type>` write the template in its place; `components check` warns of a file under
  `pages/` that draws no page type, and of two files of one name.
- **Bundles, changes, seeds and uSync files** carry no template. A Bundle Editor
  extension offers a page template under its type's name.
- **Sites:** `apps/site` and the CLI's basic template moved to `pages/`;
  `sites/harbourstone-spa` has one short template per type over `components/appPage.tsx`;
  the demo's `landingPage` has its own.
- **Site search** leaves out a page whose type has no template by asking the renderer, not the template rows.
- Tests: `tests/type-templates.test.ts`.

## Not as planned

- **`crombolo extension check` does not refuse a page type with no component of its
  name.** An extension's components are known only by running its server code, and a page
  type with no template is legitimate.
- **Found by name anywhere under `pages/`,** not only beside the definition: a TOML type
  has no file to sit beside, and one rule serves both until 509.
- **A template renamed from the back office is written straight to disk** in Shared, not
  recorded as part of the type's change, and is not done for a type renamed in a
  workspace: the change records it as changed outside. With 505.
- **Making a template from a type's screen in a workspace is still refused**
  (`PostDocumentTypeByIdTemplate`); `POST template` there works.
- **The template picker on a page and on a type stays** until 500 and 501; it offers the
  one template and changes nothing.
- **A template has no master in the Management API.** A layout is not a page type's
  template, so there is nothing for the master to name; the layout stays in the file as
  `export const layout`.
- **Site search asks the files, not the database,** whether a type has a template
  (`SearchIndex`'s `hasTemplate`). A template added to a type that had none brings its
  pages into search when they are next saved, or with `crombolo index rebuild`, which
  does not see an extension's components.
