# 511 — A form's workflows are its handlers

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** none

## Story

As someone building or running a site, I want what a form does when it is submitted or
approved called its handlers, so that it is not confused with the approval workflows
in the Workflows section.

## Context

Decided 2026-12-05, planning 503. A form's `[[workflow]]` (send an e-mail, save as
content, send to a URL, a bundle's type) shares its name with the approval workflows of
`schema/workflows/`. "Steps" is taken by paged forms (`step-pages`) and "actions" by
site routes' server actions. The new name is **handlers**, everywhere, the tables
included. 503 writes its TypeScript key as `handlers` from the start.

## What to build

- **The form designer and the docs** say Handlers: the tab, its rows, its messages, and
  `docs/forms.md`.
- **TOML** writes `[[handler]]` and `[handler.settings]`. `[[workflow]]` is still read
  until 509 takes TOML away, so `crombolo` converts a site's forms (507) from either.
- **The bundle API:** `forms: { handlers }` and `FormHandlerTypeDefinition`.
  `forms.workflows` and `FormWorkflowTypeDefinition` stay as deprecated aliases for one
  release; `docs/api/surface.json` records both.
- **A migration** renames `form_workflow` to `form_handler` and `form_workflow_secrets`
  to `form_handler_secrets`, with their columns and indexes that carry the name. Its
  `release` is the version that carries epic T, set when that release is cut. It is
  undone in every test rewind.
- **The code** follows: `form-workflows.ts` and its kin, and what a queued run is
  called.

## To check when planning

- What a queued run carries that names it (a job kind, a log name), so one queued before
  the upgrade still runs after it.
- Where the delivery API, the CSV export or entries name a form's workflows.

## Not in this story

- The approval workflows of `schema/workflows/`, which keep their name.
- Site code as a handler, typed by its form: 503 decides it.

## Acceptance criteria

- [ ] The form designer and the docs say Handlers, and no screen of a form says workflow.
- [ ] A form file in TOML writes `[[handler]]`, and one with `[[workflow]]` still loads the
  same.
- [ ] A bundle with `forms.workflows` and `FormWorkflowTypeDefinition` still works, and
  one with the new names does.
- [ ] The migration renames the tables on SQLite and Postgres, keeps their rows, and is
  undone in the test rewinds.
- [ ] A handler queued before the upgrade runs after it.
