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

## To decide when planning

- **How an extension's type finds its template today,** and whether by-name lookup
  searches the extension's components first. Not checked.
- **Whether the Delivery API exposes a page's template,** and what it says now. Not
  checked.

## Not in this story

- Typing the template from its type (499).
- The back office's screens (500, 501).
- What bundles and changes carry (505), and dropping the column (509).

## Acceptance criteria

- [ ] A page renders with the template of its type's name, sub-folder included, and with
      no template setting anywhere.
- [ ] A type file that still says `components` or `defaultComponent` is refused, named.
- [ ] A page type with no template file loads without a finding, and a page of it has no
      address of its own.
- [ ] A page whose stored template names another component renders with its type's.
- [ ] A save through the Management API carrying a template succeeds, and the page reads
      back with its type's.
- [ ] Renaming a type renames its template file.
- [ ] An extension's page type renders with the extension's template.
- [ ] On a site requiring workspaces, a template written through the Management API with
      no workspace named is refused and nothing is written; with one named it is that
      workspace's until merged, and the merged change lists it and is not of kind
      `outside`.
- [ ] `docs/rendering.md` and `docs/writing-components.md` describe the rule.
