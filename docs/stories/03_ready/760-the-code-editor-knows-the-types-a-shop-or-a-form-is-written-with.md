# 760 — The code editor knows the types a shop or a form is written with

**Epic:** U — The Components tab · **Priority:** should · **Size:** S · **Release:** 0.109.0, before `747`
**Depends on:** none

## Story

As a developer writing a component in the back office, I want the editor to know every type I may
import, so that what it underlines in red is a mistake of mine.

## Context

Found before 0.108.0, 2026-12-22, when the editor was given the entries an action imports. It still
underlines the types that only `@crombolo/core` holds, `Product`, `Money`, `Customer` and
`SchemaForm` among them, and each callback's parameter typed by one. 24 underlines are left in the
Harbourstone site's own components, most of them these. Types that only `@crombolo/server` holds, such
as `JobInfo`, are found and untyped.

`editor-types.ts` serves the editor its types: 1.62 MB, 261 KB gzipped, kept by its ETag.

`@crombolo/crombolo` in the editor is `@crombolo/render`'s sources, so it also has that package's
`defineForm` (story `741`), whose fields are any name: `fields.gusets` is not underlined there, and
`crombolo types check` finds it.

## Decisions

1. **The editor is served `@crombolo/core`'s sources** beside the render ones (maintainer, 2026-12-23), as
   they are, so that they cannot drift: about 104 KB more gzipped, 261 to 365, the first time an editor
   opens. Not built declarations, which would be no larger than today and need a build step at each
   release and a check that they are current.

Settled from the code:

2. **What `@crombolo/crombolo` types itself is served as it types it:** `defineForm` by the form's type, so that a
   form's fields complete and a mistyped one is underlined.
3. **What only `@crombolo/server` holds stays untyped,** `JobInfo` and `SiteEventHandler` among it: jobs and
   events are written in the site's configuration, which this editor does not open. Its sources are 1.4 MB
   gzipped.

## Acceptance criteria

- [ ] No component of the Harbourstone or the demo site is underlined for a type `@crombolo/crombolo`
      exports, checked by the editor's own type check.
- [ ] In a form's file `fields.` completes with its type's fields, and one it does not have is underlined.
- [ ] What it adds to the page is measured, before and after, and in the docs.
- [ ] No command: `crombolo types check` checks the same files.
- [ ] The release notes.
