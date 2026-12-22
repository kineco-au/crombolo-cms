# 741 — A form is a component over a type and an action

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740

## Story

As a developer, I want a form to be one component that names its type and its action and draws its
fields, so that everything about a form is in one file, edited as any other component is.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

```tsx
// components/forms/tableBookings.tsx
export default defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? <p>Thank you.</p> : <>{fields.name}{fields.guests}{submit('Send')}</>,
)
```

A page shows it as any component, `<TableBookings />`, and a picked one with
`<Form form={model.value('bookingForm')} />` (story `749`). `defineForm` keeps what is not markup: the
`<form>` element, the honeypot and timing guards, the error summary, the upload rules and the script
for conditions, as `<Form>` does today. It takes the place of the form's file, of story `096`'s
template found by a form's alias, and of the designer's pages, groups and columns.

Steps are markup: `<FormStep>` wraps the fields of one, and *Next* asks the server to check the
fields in the step being shown, read from the page, where today it asks for a page by its number.
That check stores nothing; the final post is checked in full (story `742`). A step is skipped when
every field in it is hidden.

## Decisions

Taken 2026-12-22, the first three asked on their own:

1. **A form is a component,** made by *New form* or by hand (story `747`), that says its name, its
   type and its action. (First decided as a template found by its type, with a builder; the
   maintainer chose this instead.)
2. **Over a type editors also use** it names the properties a visitor may fill, with a visitor's words
   beside one only where they differ:

   ```tsx
   defineForm({
     name: 'Trade sign-up',
     type: member,
     fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
     action: signUp,
   }, …)
   ```

   The longer form takes `caption`, `help`, `mandatoryMessage` and `regexMessage`, and the server's
   messages use them, so a label and its error agree. A form's own type needs no `fields`.
3. **A form over the member type may ask for a password,** for its action alone. A member's name,
   e-mail address, sign-in name and password are the account's and not properties of the type, so
   `fields` takes `name`, `email`, `username` and `password` for a member type. The password is
   checked against the site's rules, handed to the action apart (`entry.password`, story `742`), and
   never stored in an entry, sent in an e-mail or drawn again after an error. No other type, and no
   form's type, may ask for one.

Settled from the code, told to the maintainer:

4. **What a form says is read and never run,** as a type's file is, so that the back office, the
   command line, the picker and the Delivery API know a form's name, type, fields and action without
   drawing it. Its markup is run.
5. **A form's alias is its file's name,** in any folder of `components/forms/`, and it may carry a
   `key`, as a converted one does (story `751`).
6. **Markup may be left out:** the form is then drawn one field to a row in its order, by
   `components/forms/default.tsx` where the site has one.
7. **`<FormStep>`** is a step's name, with `title`, and `next` and `back` for its buttons' words.
8. **The thank-you is markup,** drawn when `sent` is given; a form without markup says "Thank you".
   `submit` is drawn as it is or with words, `{submit('Send')}`.
9. **A mandatory field the markup leaves out** is drawn after it and reported by the check, as today.

## Acceptance criteria

- [ ] `defineForm` draws a form's type with markup, without it and with `default.tsx`, each field
      whole or from its parts, `fields` typed from the type with nothing written by hand.
- [ ] A form is shown by its component from a page and a block, twice on one page, and in a
      workspace's own process.
- [ ] Over a type that is not a form's, `fields` is required, and refused without it by the compiler,
      the render and `crombolo components check`, naming the form. A form with no name, or two of one
      alias, is refused.
- [ ] `fields` takes a plain name or a property with a visitor's words, and a message about that
      field says the visitor's words; a test of each kind of message.
- [ ] Over the member type `fields` takes the account's name, e-mail address, sign-in name and
      password. A password over any other type is refused the same ways. Its input is never drawn
      with a value, after an error included.
- [ ] What a form says is read without running the file; one written so that it cannot be read (a
      name worked out by code) is refused by the check, naming the line.
- [ ] The markup is told that the form was sent and draws its own thank-you; a form without markup
      says "Thank you".
- [ ] `<FormStep>` shows one step at a time; *Next* has the server check the fields of the step
      shown and no others, storing nothing; a step whose fields are all hidden is skipped; without
      JavaScript every step shows.
- [ ] `showWhen` hides and shows in the browser, and a hidden field is in the markup, as today.
- [ ] The honeypot, the timing guard and the upload rules hold, whatever the markup.
- [ ] `crombolo forms list` and `crombolo forms show <alias>` say each form's type, fields and
      action, with `-o json`; in the CLI reference and run by a test.
- [ ] A browser test of a three-step form, a hidden step skipped, and a refused step.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
