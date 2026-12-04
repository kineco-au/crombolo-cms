# 506 — A type imported with several templates keeps one

**Epic:** T — Types and templates · **Priority:** should · **Size:** S
**Depends on:** 498

## Story

As someone importing a site from Umbraco, I want a type that allowed several templates
brought in with one, and told what was left, so that the import finishes and I know what
to look at.

## Context

`content-type-udt.ts` reads a type's `AllowedTemplates` and `DefaultTemplate`. Umbraco
lets an editor choose between templates for one type; this CMS no longer does (498).

## What to build

- **The default template becomes the type's.** The others are reported, by type.
- **A page that used one of the others** is reported too, since it will look different.

## To decide when planning

- **Keep the default and report,** as above, or refuse the import until the person
  chooses.

## Acceptance criteria

- [ ] A type with one template imports as before, with nothing reported.
- [ ] A type with three imports with its default, and the report names the other two.
- [ ] A page that used a template other than the default is named in the report.
- [ ] The import docs say what happens to extra templates.
