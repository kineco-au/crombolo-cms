# 749 — A page shows the form an editor picked, with their words around it

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** 0.109.0
**Depends on:** 741, 742

## Story

As an editor, I want to pick which form a page shows and write the words around it, so that
placing a form stays my job and not a developer's.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Today a `formPicker` property holds a form's key and hands the view its definition. A Library form
(story `239`) is an element of a type Crombolo derives from each form, in which an editor sets the
heading, an introduction, the button, the thank-you, a page to go to and who is e-mailed about each
entry, each empty one falling back to the form's own ([`forms.md`](../../forms.md), "Library forms").
With a form a component (story `741`), the picker picks a form, and the words around it are the
site's own.

## Decisions

Taken 2026-12-23, the first two asked on their own, the next two agreed the same day:

1. **No Library type for each form, and none built in.** The words an editor writes around a form are
   an element type of the site's own, with a `formPicker` and the fields the site wants, and a
   component that draws them. The types made from forms (`ensureFormLibraryTypes`) go.
2. **The page hands the form each value by name:**

   ```tsx
   <Form
     form={content.value('form')}
     values={{ button: content.text('button'), recipients: content.text('recipients') }}
   />
   ```

   The form's markup is given them, `({ fields, submit, sent, values }) => …`, and its action has
   them apart from the visitor's answers, `entry.given.recipients`.
   They go with the form in its signed field, which a visitor cannot change.
3. **The form lists the values it takes,** so that a mistyped name is found:

   ```tsx
   export const TableBookings = defineForm(
     { name: 'Table bookings', type: tableBooking, action: book,
       values: ['button', 'thanks', 'recipients'] },
     …)
   ```

   Its markup's `values` has those names and no others, for the compiler. An editor picks the form,
   so what a page hands over is checked when it is drawn: a name the form does not list is left out
   and logged with the form and the page. A form that lists none takes none. An action's
   `entry.given` is loosely typed, as several forms may share it.
4. **The form's markup is given `dictionary`,** as a page is, in the page's language:
   `({ fields, submit, sent, values, dictionary }) => …`. It is for the words used where an editor
   leaves a field empty, `submit(values.button || dictionary('forms.send'))`. A `{#key}` an editor
   writes in a value is already its words when it is handed over. An action has no dictionary: a page
   hands it the words it needs, as a value.

Settled, told to the maintainer:

5. **What is handed over is sealed as well as signed,** so that an address an editor wrote is not in
   the page's source for anyone to read. It is text, numbers and true or false, 4 KB in all; more is
   refused at the render, naming the form. A value the markup draws is in the page, as anything drawn
   is.
6. **A form used with no values,** or without one its code reads, has it `undefined`: the code says what
   to use then, `submit(values.button || 'Send')`.
7. **The picker** lists the site's forms (story `741`) and stores the form's key, or its alias where it
   has none. Its screen is as it is, without the grouping by Library form.
8. **An entry records the page it was sent from,** which `form_entry` has a column for and nothing
   fills. The Inbox and `crombolo entries list` filter by it where they filter by Library form; an
   entry from before keeps its Library form's name.
9. **Which action:** the one the form names (stories `741`, `742`).
10. **A site with Library forms** is given an element type in its own code at the upgrade, with the
    fields they have today, and its elements are changed to it (story `751`).

## Acceptance criteria

- [x] A `formPicker` property lists the site's forms, stores the form's key or alias, and hands the
      view the form; `<Form form={model.value('contactForm')} />` draws it with its markup, on a page,
      in a block and in a Library element. A picked form that is gone draws nothing and is logged.
- [x] A value stored before the upgrade still resolves, as a converted form keeps its key.
- [x] `values` reach the form's markup and its action, apart from the visitor's answers and never
      among them, and survive a refused post and a check of one step; a test of each.
- [x] They cannot be read in the page's source or changed: a test that looks for one in the answer,
      one that changes the field, and one that sends another form's.
- [x] A value the form does not list is a type error in its markup, and handed over by a page is left
      out and logged once, naming the form, the page and the value; a test of each.
- [x] `dictionary` in a form's markup answers in the page's language, with its fallbacks, on the first
      draw, after a refused post and in the thank-you; a `{#key}` in a value reads as its words in
      the markup and in the action.
- [x] The same from a workspace's site, run by the workspace.
- [x] An app that draws a form (story `748`) hands none over, and the docs say so.
- [x] An entry records the page it was sent from, and the Inbox and `crombolo entries list --page`
      filter by it.
- [x] `crombolo content` commands set a picker's value by the form's alias; run by a test.
- [x] The demo site's contact page has an element with a form, a heading, a button's word and an
      address, as the worked example. Its words where an editor leaves one empty are the
      dictionary's, tested in English and Spanish.
- [x] `docs/forms.md`, `docs/writing-components.md` and the release notes.
- [ ] Tests on SQLite and Postgres. (SQLite run; Postgres and the browser tests are CI's.)

## Implementation

Described in [`forms.md`](../../forms.md), "A form an editor picks". Where it is:

- **`packages/render/src/form-component.ts`**: `values` and `dictionary` in a form's markup, `givenTo`, which
  holds what a page hands over to the form's list, and `drawPicked`, which `<Form>` (`forms.ts`) draws a
  picked form with. `packages/crombolo/src/forms.ts` types the names.
- **`packages/server/src/site-forms.ts`**: the values sealed in the signed `__form` field, `v` in its payload.
  `ActionForm.values`, `ActionPost.form.values` and `entry.given` are the same object on the way in.
- **`packages/render/src/published-cache.ts`**, `#formsIn`: what a picker's value reads as, a Library form, a
  form's file or a `PickedForm`.
- **`packages/server/src/form-picks.ts`**: the forms there are to pick, in Main or a workspace; the back
  office reads them at `api/forms/made-forms`, and `siteValueRefs` and `compileSeed` store an alias by it.
- **`packages/server/src/entry-pages.ts`**: the pages a form's entries were sent from, by name.
- **`tests/picked-forms.test.ts`, `picked-forms-cli.test.ts`**, and cases in `site-forms.test.tsx`,
  `site-forms.types.tsx`, `form-actions-tried.test.ts`, `form-picker.test.ts`, `inbox-model.test.ts` and
  `crombolo-demo.test.ts`. A step in `tests/browser/forms.browser.ts`. No migration.

What a reader would not expect:

- **The key the values are sealed with is made from the site's form signing key,** which every site has. A
  `CROMBOLO_SECRET_KEY` may be missing, and nothing falls back to sending them readable.
- **A picker's value is read by the forms of the views drawing the page,** so a workspace's form is its own.
  Read outside a page it is by Main's.
- **`<Form values>` was the answers to show again** for a form's file's definition, each a list, and is that
  still for one: what is not a list is left out there, so one component serves both kinds.
- **What is said once is said once for each process,** by its message, on the console as the renderer's other
  problems are.
- **A form drawn directly takes `values` too,** typed by its list. The story said it of a picked one alone.
- **An entry's page was recorded by story `742` already;** the old forms' endpoint records none.
- **`sentFrom`** is the filter's name in an address, as `page` is the list's own page there.
- **The filter by Library form** is no longer in the Inbox. The routes and `crombolo entries --library` still
  take it, for entries from before.
- **`crombolo content` refuses an alias that is no form's.** It stored any text before, and the alias of a form
  with a key, which then drew nothing.

For the stories after it:

- **`748`**: the Delivery API answers a picked form as `{ id, alias, name }`, expanded or not (`output.ts`). The
  test "reaches an app in the language it asks for" of `crombolo-demo.test.ts` waits for it as a `todo`.
- **`746`**: the demo's `Contact` form takes `recipients` and has no action to use it yet.
- **`751`**: a Library form becomes an element of a type like the demo's `formBlock`, its picker holding the
  form's key; `submitLabel`, `messageOnSubmit` and `recipients` go in the form's `values`, the heading and
  introduction are drawn by the element's component, and `redirectTo` is its action's.
- **`752`**: takes `ensureFormLibraryTypes` and its folder, `libraryForm` and the first two branches of
  `#formsIn`, `written` in `form-picks.ts`, the `library-forms` route, `libraryForms` and `forms` in
  `form-picker-options.js`, `SchemaForm` from a picker's type, and `<Form>`'s old half. `entryPlace` reads a
  Library form's name by its element's key, whatever its type is by then.
- **`crombolo forms show` counts the pages whose own property picks a form,** and not one picked in a block, as
  before. It matters more now that a form is picked in one.
