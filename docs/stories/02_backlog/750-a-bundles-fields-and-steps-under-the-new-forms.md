# 750 — A bundle's fields and steps under the new forms

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 740, 746

## Story

As a bundle's author, I want what my bundle adds to forms to work with forms as types, so that a
site using it loses nothing at the upgrade.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

A server bundle can add field types and handler types to forms today
([`forms.md`](../../forms.md), "Types from a bundle"), a handler running in the bundle's own
process. With forms as types, a bundle's field is a property editor with an input a visitor can
use, and a bundle's handler is something a form's action calls.

To be checked in the code before planning: which bundles add either, and how a bundle adds a
property editor today.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **A bundle's field:** a property editor that says it has a public input and supplies it
   (proposed).
2. **A bundle's handler:** a function the bundle exports for actions, run in the bundle's process
   as now, intercepted off the live site by its name (proposed).
3. **The deprecated names** (`forms.workflows`, `FormWorkflowTypeDefinition`): gone with story
   `752`, or kept one release more.

## Acceptance criteria

- [ ] A bundle's property editor marked as fillable by a visitor may be used in a form's type, is
      drawn by `<Form>`, and is checked on the server by the bundle's own check.
- [ ] A bundle's step is called from a form's action, on the live site and intercepted.
- [ ] `crombolo extension check` refuses a bundle declaring a field or handler the old way, saying
      what to declare in its place.
- [ ] A test with a bundle adding one of each.
- [ ] `docs/forms.md`, the bundle author's docs and the release notes.
- [ ] Tests on SQLite and Postgres.
