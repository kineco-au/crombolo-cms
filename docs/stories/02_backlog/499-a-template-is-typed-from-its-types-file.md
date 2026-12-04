# 499 — A template is typed from its type's file

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 498

## Story

As someone writing a template, I want its props typed from the type's own file, so that
reading a property the type does not have fails the check and not the page.

## Context

Templates are typed through `schema/content-types.d.ts`, which `crombolo generate` writes
and nobody is made to re-run. A template can read a property its type lost, and nothing
says so until the page renders.

## What to build

- **A template imports its type** (`import type { blogPost } from
  './blogPost.ts'`) and takes `PageProps<typeof blogPost>`. Blocks take
  `BlockProps<typeof heroBlock>`; Library elements the same way.
- **The import is type-only,** erased when the template is compiled, so the type's file is
  still never run.
- **A partial asks for properties, not a type,** and accepts any type that has them.
- **`types check` type-checks the templates.**
- **`generate` stops writing `content-types.d.ts`.** `generate --delivery` stays, for apps
  outside the site.

## Not in this story

- Showing these errors in the back office's editor (501).

## Acceptance criteria

- [ ] `model.value('tags')` in a template has the property's type with no cast.
- [ ] A template reading a property its type does not have fails `types check`, naming the
      file and the line.
- [ ] A property that comes from a composition is typed on the page that takes it.
- [ ] A template compiles and renders with its type's file never imported at run time.
- [ ] `generate` writes no `content-types.d.ts`, and `generate --delivery` still writes
      its types.
- [ ] `docs/rendering.md`, "Typed pages", describes this.
