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

## Abandoned (2026-12-05)

Superseded by 498 and 508. The importer from Umbraco left this repository in 279, and
nothing here takes several templates for a type any more: since 498 the Management API
ignores a type's allowed and default templates, and 508's `siteFiles` takes one template
for each type, by its alias. The choice it was to make, keeping the default template and
reporting the others and the pages that used them, or refusing the import, belongs to the
converter, and is made in its own backlog.
