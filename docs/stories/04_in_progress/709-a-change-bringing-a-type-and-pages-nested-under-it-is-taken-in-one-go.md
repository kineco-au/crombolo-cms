# 709 — A change that brings a type and the pages nested under it is taken in one go

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** —
**Depends on:** 651, 695

## Story

As someone who makes a page type that allows pages of its own kind under it, then makes pages of
it nested under each other, I want all of that to arrive in a copy of the site that has none of
it yet as one change, so that a new section of a site can arrive in one go.

## Context

Found by another session while running 0.106.0.

- **On the first copy**, in workspaces each merged in turn: a page type `T` is made, then
  changed to allow `T` under it. Pages of `T` are made, `P` and `C` at the top and `A` and `B`
  under `P`. Then `B` is sorted before `A`, and `C` is moved under `P`. Every step is taken.
- **On a second copy with no `T`,** all of it, type included, is staged into one workspace and
  merged. The merge is refused, once for each nested page: *It cannot be merged as it is.
  "A": "T" isn't allowed under "P".*
- **Why, from the code.** `misplacedUnder` (`packages/transfer/src/check.ts`, story 651) checks a
  page's place against the types as the change leaves them where it has them (`typesAfter`).
  Otherwise it falls back to the site's own types (`placementRefusal`), and the site has no
  `T`. The write may also place pages before `T`'s allowed children are written. Which of the
  two refuses here is found by the test.

## Decision

Maintainer, 2026-12-21:

1. **Every route.** Wherever a change brings types, its pages are checked against those types
   as the change leaves them, and types are written before the pages placed by them: a
   workspace merge, an import staged into a workspace (stories 695, 700), a change from another
   copy, and a site-file import.
2. **Only what the change brings or moves is checked.** Where a change narrows what a type
   allows, pages already in the site stay where they are, as they do when a type is narrowed in
   the back office. New pages can't be put there.

## Acceptance criteria

- [ ] A test, failing first: a workspace bringing `T` (allowing `T` under it) and pages of `T`
      nested and sorted under each other merges into a Main without `T`, with the pages in
      their places and order.
- [ ] The same change is taken as a staged import, as a change from another copy, and as a
      site-file import.
- [ ] A page brought under a parent whose type doesn't allow it, in the site or in the change,
      is still refused in the same words.
- [ ] A change narrowing a type's allowed children merges, and the pages already under it stay.
- [ ] Tests on both databases. The release notes carry it under `### Fixed`.
