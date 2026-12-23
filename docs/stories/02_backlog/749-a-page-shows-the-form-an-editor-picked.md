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

Taken 2026-12-23, the first two asked on their own:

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

Settled, told to the maintainer:

3. **What is handed over is sealed as well as signed,** so that an address an editor wrote is not in
   the page's source for anyone to read. It is text, numbers and true or false, 4 KB in all; more is
   refused at the render, naming the form. A value the markup draws is in the page, as anything drawn
   is.
4. **A form used with no values,** or without one its code reads, has it `undefined`: the code says what
   to use then, `submit(values.button || 'Send')`.
5. **The picker** lists the site's forms (story `741`) and stores the form's key, or its alias where it
   has none. Its screen is as it is, without the grouping by Library form.
6. **An entry records the page it was sent from,** which `form_entry` has a column for and nothing
   fills. The Inbox and `crombolo entries list` filter by it where they filter by Library form; an
   entry from before keeps its Library form's name.
7. **Which action:** the one the form names (stories `741`, `742`).
8. **A site with Library forms** is given an element type in its own code at the upgrade, with the
   fields they have today, and its elements are changed to it (story `751`).

## Acceptance criteria

- [ ] A `formPicker` property lists the site's forms, stores the form's key or alias, and hands the
      view the form; `<Form form={model.value('contactForm')} />` draws it with its markup, on a page,
      in a block and in a Library element. A picked form that is gone draws nothing and is logged.
- [ ] A value stored before the upgrade still resolves, as a converted form keeps its key.
- [ ] `values` reach the form's markup and its action, apart from the visitor's answers and never
      among them, and survive a refused post and a check of one step; a test of each.
- [ ] They cannot be read in the page's source or changed: a test that looks for one in the answer,
      one that changes the field, and one that sends another form's.
- [ ] The same from a workspace's site, run by the workspace.
- [ ] An app that draws a form (story `748`) hands none over, and the docs say so.
- [ ] An entry records the page it was sent from, and the Inbox and `crombolo entries list --page`
      filter by it.
- [ ] `crombolo content` commands set a picker's value by the form's alias; run by a test.
- [ ] The demo site's contact page has an element with a form, a heading, a button's word and an
      address, as the worked example.
- [ ] `docs/forms.md`, `docs/writing-components.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
