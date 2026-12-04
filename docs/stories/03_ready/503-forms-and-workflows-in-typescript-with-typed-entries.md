# 503 — Forms and workflows in TypeScript, with typed entries

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496, 497

## Story

As someone building a site, I want forms and workflows written as TypeScript files, so
that a handler knows the fields of its form and a workflow names real types and groups.

## Context

Decided 2026-11-21: forms and workflows are both code. They change with a deploy or a
change, not on the serving site.

## What to build

- **`schema/forms/*.ts` and `schema/workflows/*.ts`,** in the restricted form.
- **Logic is named, never written, in the file.** A validator or a submit step is a
  function elsewhere, named in the file.
- **A handler is typed by its form:** `FormEntry<typeof contact>`.
- **A workflow imports** the types it covers and the groups that approve.
- **The form editor and the workflow designer** save through the writer of 497, and each
  gets Source as types have (501).

## Not in this story

- Form submissions and workflow requests, which are data and stay where they are.

## Acceptance criteria

- [ ] A form and a workflow as TypeScript behave as their TOML did.
- [ ] A handler reading a field its form does not have does not compile.
- [ ] A workflow naming a group or a type that does not exist does not compile.
- [ ] A save from the form editor and from the workflow designer keeps comments.
- [ ] A file that writes logic inline is refused, with its line.
- [ ] `docs/forms.md` and `docs/workflows.md` describe the files.
