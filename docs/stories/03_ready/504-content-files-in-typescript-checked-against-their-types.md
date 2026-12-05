# 504 — Content files in TypeScript, checked against their types

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496

## Story

As someone seeding a site with content, I want pages and Library items written as files
checked against their types, so that a wrong property is found before the import.

## Context

Content files are most of a site's TOML and the noisiest to write by hand. If the epic's
scope has to shrink, this is the story to leave out: the proposal says so.

## What to build

- **Pages, Library items, media sidecars, a Library folder's `.folder.toml` and the
  dictionary** in the restricted form, each typed by its content type:

  ```ts
  import { page } from '@crombolo/crombolo/content'
  import { homePage } from '../../components/pages/homePage.ts'

  export default page(homePage, {
    name: { 'en-US': 'Home', 'es-ES': 'Inicio' },
    values: { 'en-US': { title: 'Crombolo' } },
  })
  ```
- **Read, never run,** as types are.
- **Exports write this form.**

## To decide when planning

- **Whether this story is in scope at all.** Leaving it out means content stays in a data
  format, which 509 then has to allow.
- **How a large export is checked** without the compiler loading thousands of pages.
- **Long HTML:** a template literal, or a file beside the page.

## Acceptance criteria

- [ ] A site's content as TypeScript imports to the same pages, Library items, media and
      dictionary as from TOML.
- [ ] A page file with a property its type does not have does not compile.
- [ ] A content file is read without being run.
- [ ] An export of a site writes files that import back to the same content.
- [ ] A site of several thousand pages is checked in a time measured and written down.
- [ ] `docs/content-transfer.md` describes the files.
