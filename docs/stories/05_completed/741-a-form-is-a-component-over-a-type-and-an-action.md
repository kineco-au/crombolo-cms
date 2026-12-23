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
export const TableBookings = defineForm(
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
10. **A form is exported by name,** `export const TableBookings = defineForm(…)`, one to a file, so that its
    tag is its file's to say and not each page's (maintainer, 2026-12-23; it was the default export until
    then). A default export is refused, with what to write. A page's and a block's templates, and
    `default.tsx`, stay default exports: nothing imports them by a name.

## Acceptance criteria

- [x] `defineForm` draws a form's type with markup, without it and with `default.tsx`, each field
      whole or from its parts, `fields` typed from the type with nothing written by hand.
- [x] A form is shown by its component from a page and a block, twice on one page, and in a
      workspace's own process.
- [x] Over a type that is not a form's, `fields` is required, and refused without it by the compiler,
      the render and `crombolo components check`, naming the form. A form with no name, or two of one
      alias, is refused.
- [x] `fields` takes a plain name or a property with a visitor's words, and a message about that
      field says the visitor's words; a test of each kind of message.
- [x] Over the member type `fields` takes the account's name, e-mail address, sign-in name and
      password. A password over any other type is refused the same ways. Its input is never drawn
      with a value, after an error included.
- [x] What a form says is read without running the file; one written so that it cannot be read (a
      name worked out by code) is refused by the check, naming the line.
- [x] The markup is told that the form was sent and draws its own thank-you; a form without markup
      says "Thank you". (After a post that is checked and kept, by story `742`: `form-posts.test.ts`.)
- [x] `<FormStep>` shows one step at a time; *Next* has the server check the fields of the step
      shown and no others, storing nothing; a step whose fields are all hidden is skipped; without
      JavaScript every step shows.
- [x] `showWhen` hides and shows in the browser, and a hidden field is in the markup, as today.
- [x] The honeypot, the timing guard and the upload rules hold, whatever the markup. (Drawn whatever
      the markup; held to by the whole post by story `742`, `form-posts.ts` and its test.)
- [x] `crombolo forms list` and `crombolo forms show <alias>` say each form's type, fields and
      action, with `-o json`; in the CLI reference and run by a test.
- [x] A browser test of a three-step form, a hidden step skipped, and a refused step. (Written, not run:
      CI runs it.)
- [x] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [x] Tests on SQLite. Postgres is run by CI on the push to `main`.

## Implementation

Described in [`forms.md`](../../forms.md), "A form as a component". Where it is:

- **`packages/core/src/site-forms.ts`**: `SiteForm`, what a form says, and `ACCOUNT_FIELDS`, a member's
  name, e-mail address, sign-in name and password as fields. `FormInput` has `password`.
- **`packages/schema/src/site-forms.ts`**: `siteFormsIn(componentsDir, set)` reads every form, with a
  problem at its file and line for each that cannot be. `parseCallObject` (`definition-parse.ts`) reads the
  call's object alone, so the rest of the file may be any code.
- **`packages/render/src/form-component.ts`**: `defineForm`, `FormStep`, `FormField`, and
  `formMarkupProblems`, which draws a form's markup for the check. `packages/crombolo/src/forms.ts` types it.
- **`packages/render/src/form-script.ts`**: steps, and the three operators renamed by story `740`.
- **`packages/server/src/site-forms.ts`**: `siteFormsReader`, `formTransform`, the signed `__form` field,
  `checkFormStep` and `siteFormFindings`.
- **`tests/site-forms.test.tsx`, `site-forms-served.test.ts`, `site-forms.types.tsx`,
  `tests/browser/site-forms.browser.ts`**.

What a reader would not expect:

- **The call's `type`, `fields` and `name` are not used as a form is drawn.** The renderer tells each
  form the file it came from (`rememberFormFile`), and what it says is found by that. Only the markup and
  the action's function are the call's.
- **A generation of the views holds a form without the types it imports** (`withoutFormTypes`), as a
  member type's file is in `schema/`, outside `components/`, and could not be imported from a copy of the
  views. The source is kept in the generation's `.forms/`, and read from there.
- **What is placed is found in the HTML,** by a field's name or `data-field`, not by which props were
  read, so that destructuring `submit` does not count as drawing it.
- **`{submit}` is a function whose prototype is `RawHtml`'s,** so it draws as it is and when called.
- **A form with no action posts to `/crombolo/actions/keep-entries`,** which is no action's id, as an id
  always has a dot. Only a step's check is answered there until story `742`.
- **A step's check is a post to the form's action with `__step`.** `postToAction` never runs the action for
  one, a workspace's is not audited, and it is always answered in JSON.

For the stories after it:

- **`742`**: `ActionRun` is given `post`, an `ActionPost`: the form's alias, which on the page, when it was
  drawn and in which language, as signed, in Main and in a workspace's process. `currentForms()` (Main) and
  `formsFor()` (a workspace's views) say what it asks. The honeypot is taken out before the action runs,
  and nothing reads it yet; the timing is `post.form.at`. The flash has `form`, with what was typed as
  lists and never `password`. `checkAnswers` leaves a password out of what to keep.
- **`747`**: `markup` says whether a form has its own, and `formMarkupProblems` what it leaves out.
- **`749`, `745`**: a setting more is a name in `FORM_SAYS`; a value may be `module.name`.
- **`751`**: a field's class is by its input, `crombolo-form__field--text`, where a form's file gave its
  field type, `--shortAnswer`. `default.tsx` is given `fields`, `submit` and `sent`: one written for
  `pages` cannot draw a form of this kind, and `crombolo components check` says so.
