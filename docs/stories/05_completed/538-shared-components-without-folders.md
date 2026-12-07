# 538 — Shared components without folders

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As an editor of a site's code in the back office, I want Components → Shared to list the
shared components themselves, so that I am not shown folders I do not need, or a form's
template that its form already edits.

## Context

The Shared tree listed `components/` with the type folders left out, so a site showed
`shared/` and `forms/` as folders. `forms/` holds each form's definition and template;
the definition was left out, the template (`contact.tsx`) was not, so it could be edited
in two places.

## Decisions (2026-12-07)

- **The tree only; nothing moves on disk.** The tree's root is `components/shared/`: its
  files at the top, and one made there is written to `components/shared/`. Other folders
  under `components/`, `forms/` among them, are not shown. The file API's paths stay
  relative to `components/` (`shared/layout.tsx`), so links, pickers and editors keep
  working.

## Acceptance criteria

- [x] The Shared tree's root lists the contents of `components/shared/`, and no
      `shared/` or `forms/` folder.
- [x] A component or folder made at the root is written to `components/shared/`.
- [x] A folder inside `components/shared/` still shows, under the root.
- [x] The root's count is what it lists.
- [x] Covered by unit tests.

## Implementation (2026-12-07)

- `registerFileSystemHandlers` takes `top`, the folder the tree starts in: the root lists
  it, an entry in it is placed at the root (`placed`), ancestors stop at it, and a file or
  folder made at the root is made in it (`madeIn`). `routes.ts` gives the components tree
  `shared`, leaving out only `.form.ts` within it.
- Harbourstone as a single-page app moved `components/appPage.tsx` to
  `components/shared/appPage.tsx`.
- Tests: `tests/file-systems.test.ts` (story 538, and the file API one level down),
  `tests/type-tree.test.ts`, `tests/sites.test.ts`.
