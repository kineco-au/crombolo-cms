# 741 — `<Form>` draws a form's type, with its template and its steps

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** the one after 0.108.0
**Depends on:** 740

## Story

As a developer, I want `<Form>` to draw a form's type, laid out and stepped by a template I write,
so that how a form looks and flows is all in one place.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

`<Form type={…}>` draws every property of a form's type; over a type editors also use it draws
only the properties named in `fields`, and is refused without them. The template is story `096`'s
(`components/forms/<alias>.tsx`, `default.tsx`, `FormLayoutProps`), typed from the type's file.
Without one a form is drawn one field to a row in the type's order.

Layout is the template's alone: pages, groups, columns, presentational and hidden fields, the
submit label and the thank-you. So are steps: `<FormStep>` wraps the fields of one, and *Next* asks
the server to check the fields in the step being shown, read from the page, where today it asks for
a page by its number. That check stores nothing; the final post is checked in full (story `742`).
A step is skipped when every field in it is hidden.

`<Form>` keeps the `<form>` element, the honeypot and timing guards, the error summary, the upload
rules and the script for conditions, as today.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The visitor's words over an editors' type:** `fields` takes a caption beside a property
   (`{ property: 'email', caption: 'Your email' }`) (proposed); or the template alone carries them.
2. **The step's name:** `<FormStep>` (proposed), or `<FormPage>` kept.
3. **A mandatory field the template leaves out:** drawn after its markup and reported by the
   check, as today (proposed).
4. **The thank-you:** a part of the template's props, drawn by `<Form>` where the template places
   none (proposed).
5. **Each allowed editor's public input:** its markup, and whether a site may replace it for every
   form (`default.tsx`'s job today).

## Acceptance criteria

- [ ] `<Form type>` draws a form's type with no template, and with `components/forms/<alias>.tsx`
      and `default.tsx`, each field whole or from its parts, typed from the type's file.
- [ ] Over a type that is not a form's, `fields` is required: without it the render is refused,
      naming the type, and `crombolo types check` reports it at its file and line.
- [ ] `<FormStep>` shows one step at a time; *Next* has the server check the fields of the step
      shown and no others, storing nothing; a step whose fields are all hidden is skipped; without
      JavaScript every step shows.
- [ ] `showWhen` hides and shows in the browser, and a hidden field is in the markup, as today.
- [ ] The honeypot, the timing guard and the upload rules are `<Form>`'s, whatever the template.
- [ ] `crombolo components new forms/<alias>` writes a template that draws the form as it is drawn
      without one; in the CLI reference and run by a test.
- [ ] A browser test of a three-step form, a hidden step skipped, and a refused step.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
