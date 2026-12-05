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
  `forms.workflows` and `FormHandlerTypeDefinition` stay as deprecated aliases for one
  release; `docs/api/surface.json` records both.
- **A migration** renames `form_workflow_run` to `form_handler_run` and
  `form_workflow_secret` to `form_handler_secret`, with their columns and indexes that
  carry the name. Its
  `release` is the version that carries epic T, set when that release is cut. It is
  undone in every test rewind.
- **The code** follows: `form-handlers.ts` and its kin, and what a queued run is
  called.

## Built (2026-12-05)

- **Found when building:** the tables are `form_workflow_run` and `form_workflow_secret`,
  not as first written. A queued run carries only its handler's name and type, whose
  values do not change, so a run queued before the upgrade is claimed after it. The
  Delivery API and the CSV export never name a form's handlers.
- **Migration 117** (`form-handler-names.ts`, `RenameFormWorkflowsToHandlers`) renames
  both tables and their `workflow_*` columns, makes the run indexes again under the new
  names, and on Postgres renames the secret table's key. Kind `expand`, as 027's rename
  of `created_package` was. Its `release` is `0.92.0` until the release that carries
  epic T is cut, which sets it. Undone in every rewind (`undoFormHandlerNames` in
  `tests/support/db.ts`, and the `crombolo upgrade` integration test).
- **The model and code:** `SchemaForm.handlers`, `SchemaFormHandler`, `FormTypes.handlers`,
  `FormHandlerType…`, `form-handlers.ts` in the server and in data, the job
  `runFormHandlers`, and the back office's own API (`handlers`, `handlerCount`,
  `…/handlers/<key>/secrets/…`). Problems name `handler[n]`.
- **TOML:** written as `[[handler]]`; `[[workflow]]` still read the same, and a file
  holding both is refused. This repository's sites and fixtures use `[[handler]]`.
- **Deprecated for one release:** a bundle's `forms.workflows`,
  `FormWorkflowTypeDefinition`, `FormWorkflowRunContext` and `FormWorkflowRunResult`,
  and `crombolo forms workflow add|update|remove` (oclif aliases).
- **An extension's process** is told `handlers` and called with `handler` frames. The CMS
  builds its own runner into each extension, so both ends change together; the runner
  reads an extension's `forms.workflows` as well as `forms.handlers`.
- **The designer** says Handlers: the box, "Add a handler", "Handler name", "Remove
  handler". `docs/forms.md` and the docs that named form workflows say handlers.
- **Tests:** `tests/form-handler-names.test.ts` (both TOML keys, both refused together,
  a bundle under either name, the migration keeping a queued run and a secret, on SQLite
  and Postgres); the form tests renamed with the code.

## Not as planned

- The CLI's old commands are kept as deprecated aliases, which the story did not name.
- Migration 117 names `0.92.0` for now, as every migration added since a release has;
  the release of epic T sets it.

## To check when planning

- What a queued run carries that names it (a job kind, a log name), so one queued before
  the upgrade still runs after it.
- Where the delivery API, the CSV export or entries name a form's workflows.

## Not in this story

- The approval workflows of `schema/workflows/`, which keep their name.
- Site code as a handler, typed by its form: 503 decides it.

## Acceptance criteria

- [x] The form designer and the docs say Handlers, and no screen of a form says workflow.
- [x] A form file in TOML writes `[[handler]]`, and one with `[[workflow]]` still loads the
  same.
- [x] A bundle with `forms.workflows` and `FormHandlerTypeDefinition` still works, and
  one with the new names does.
- [x] The migration renames the tables on SQLite and Postgres, keeps their rows, and is
  undone in the test rewinds.
- [x] A handler queued before the upgrade runs after it.
