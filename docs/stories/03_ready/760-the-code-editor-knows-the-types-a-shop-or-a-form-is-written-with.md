# 760 — The code editor knows the types a shop or a form is written with

**Epic:** U — The Components tab · **Priority:** should · **Size:** S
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

## Acceptance criteria

- [ ] No component of the Harbourstone or the demo site is underlined for a type `@crombolo/crombolo`
      exports, checked by the editor's own type check.
- [ ] What it adds to the page is measured, before and after, and in the docs.
- [ ] No command: `crombolo types check` checks the same files.
- [ ] The release notes.
