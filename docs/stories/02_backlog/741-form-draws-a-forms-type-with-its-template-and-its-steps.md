# 741 — `<Form>` draws a form's type, with its template and its steps

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740

## Story

As a developer, I want `<Form>` to draw a form's type, laid out and stepped by a template I write,
so that how a form looks and flows is all in one place.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.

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

Taken 2026-12-22, the first two asked on their own:

1. **A visitor's words over a type editors also use go beside the property,** and only where they
   differ: `fields={['name', { property: 'tradingName', caption: 'Your company' }]}`. A plain name
   takes the type's own label. The longer form takes `caption`, `help`, `mandatoryMessage` and
   `regexMessage`, and the server's messages use them, so a label and its error agree. A form's own
   type needs no `fields`: `<Form type={enquiry} />`.
2. **A form over the member type may ask for a password,** for its action alone. A member's name,
   e-mail address, sign-in name and password are the account's and not properties of the type, so
   `fields` takes `name`, `email`, `username` and `password` for a member type. The password is
   checked against the site's rules, handed to the action apart (`entry.password`, story `742`), and
   never stored in an entry, sent in an e-mail or drawn again after an error. No other type, and no
   form's type, may ask for one.

Settled from the code, told to the maintainer:

3. **`<FormStep>`** is a step's name, with `title`, and `next` and `back` for its buttons' words.
4. **A mandatory field the template leaves out** is drawn after its markup and reported by the
   check, as today.
5. **The thank-you is the template's:** its props carry `sent`, and it draws what it likes. A form
   with no template says "Thank you". `submit` is drawn as it is or with words, `{submit('Send')}`.
6. **Every form at once** is restyled in `components/forms/default.tsx`. `<Form>`'s `components` and
   `className`, deprecated already, are not carried over.

## Acceptance criteria

- [ ] `<Form type>` draws a form's type with no template, and with `components/forms/<alias>.tsx`
      and `default.tsx`, each field whole or from its parts, typed from the type's file.
- [ ] Over a type that is not a form's, `fields` is required: without it the render is refused,
      naming the type, and `crombolo types check` reports it at its file and line.
- [ ] Over a type that is not a form's, `name` is required too (story `744`), and refused without it.
- [ ] `fields` takes a plain name or a property with a visitor's words, and a message about that
      field says the visitor's words; a test of each kind of message.
- [ ] Over the member type `fields` takes the account's name, e-mail address, sign-in name and
      password. A password in `fields` over any other type is refused by the render and by
      `crombolo types check`. Its input is never drawn with a value, after an error included.
- [ ] A template is told that the form was sent and draws its own thank-you; a form without one
      says "Thank you".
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
