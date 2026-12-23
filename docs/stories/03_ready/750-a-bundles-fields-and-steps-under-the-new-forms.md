# 750 — A bundle's fields and steps under the new forms

**Epic:** J — Forms · **Priority:** should · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 746

## Story

As a bundle's author, I want what my bundle adds to forms to work with forms as types, so that a
site using it loses nothing at the upgrade.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

A server bundle's `forms` adds field types and handler types today (story `095`,
[`forms.md`](../../forms.md), "Types from a bundle"). What the code says of them, read 2026-12-23:

- **An installed extension cannot add a field type.** `isolationProblems` refuses to start one that
  does, as its markup would be drawn in the site's process. Only a bundle that the site's
  `crombolo.config.ts` imports can, and the boot warns of those.
- **It can add a handler type,** run in its own process (`process.call('handler', …)`), from the
  handlers' queue: five tries, 1, 5, 15 and 60 minutes apart.
- **It cannot add a property editor,** of any sort. It can add components (story `312`), held to
  markup with no script in it (story `330`), under the `templates` grant.
- **Nothing in this repository declares either,** but the tests' own bundle.

## Decisions

Taken 2026-12-23, the first two asked on their own:

1. **An extension's field is a kind of property.** The extension declares it, with its input and its
   check, and a form's type names it with its settings:

   ```ts
   // the extension
   fields: {
     postcode: {
       name: 'Postcode',
       stores: 'string',
       settings: [{ key: 'country', label: 'Country', kind: 'text', required: true }],
       validate: (value, settings) => …,       // a message when it is wrong
       input: ({ name, id, value, settings }) => <input … />,
     },
   }
   // the site's type
   postcode: { type: extensionField('acme-forms/postcode', { country: 'AU' }), name: 'Postcode' }
   ```

   The form's markup draws it as any field, `{fields.postcode}`. (A component the markup draws over an
   ordinary property was offered and not chosen.)
2. **What an extension does with a form is a function the action calls, in the background,** as an
   e-mail is sent (story `746`):

   ```ts
   await site().extension('acme-crm').handoff({ email: entry.values.email })
   ```

   Nothing runs until the action has answered without refusing or throwing. It is tried five times, 1,
   5, 15 and 60 minutes apart, unless the function answers that trying again is no use, and a final
   failure is in Background jobs. The action cannot use what comes back.

Settled, told to the maintainer:

3. **An extension's field is for a form's type only.** A page's, a block's or a member's property needs
   an editor in the back office, and an extension brings no code to it (story `431`). `extensionField`
   on any other type is refused by the compiler and by `crombolo schema check`.
4. **The value is a built-in kind,** `string`, `strings`, `number` or `boolean`, checked as that kind
   and by `mandatory` first, then by the extension. Entries, exports, conditions and the Inbox read it
   without calling the extension.
5. **Its input and its check run in the extension's process.** One that does not answer in time, or
   throws, refuses the field: the visitor is asked to try again and keeps their answers. Nothing is
   accepted unchecked.
6. **The input is held to markup with no script,** as an extension's component is, and needs the
   `templates` grant, as it is drawn on the site's pages.
7. **An extension that is gone, off or not granted:** its field is drawn as unavailable to whoever is
   signed in to the back office, the form is not offered to a visitor and takes no post, and the log
   says why. Entries it took stay readable. Removing it or turning it off names the forms that use
   it first, in Installed and on the command line.
8. **A function that cannot be called,** its extension gone or never offering it, answers `notFound`,
   naming it, before anything is queued.
9. **Off the live site a function is held back with nothing to wrap,** under the site's `interceptIn`,
   and listed as `acme-crm.handoff` with what it was given.
10. **`functions: { handoff }`** in the extension's declaration, given what the action passes and what a
    handler is given today: `fetch`, `sendEmail`, `log`, `signal` and the attempt. Given an entry, it
    has what `site().http.post` sends of one (story `746`), sensitive answers left out unless asked
    for, a password never.
11. **A bundle's `forms` goes whole,** the deprecated names (`workflows`, `FormWorkflowTypeDefinition`)
    with it: every one has to be written again for this release in any case. One that still declares it
    is refused, naming the field or handler and what to write.
12. **A bundle the site's config imports** declares the same `fields` and `functions`, and runs in the
    site's process, as the rest of it does.
13. **An app** (story `748`) is told the field's name, what it stores and its settings, and draws its
    own input. The extension's check runs on its post.

## Acceptance criteria

- [ ] An extension running in its own process declares a field: it is drawn by a form, on a page, from
      its process; its check refuses a wrong value beside the field, on a whole post and on a step.
- [ ] A field whose extension throws, or does not answer in time, refuses the post, keeping the
      answers; a test of each. No post is accepted with the check not run.
- [ ] `extensionField` on a page, block or member type is refused, by the compiler and by `crombolo
      schema check`; one naming a field or a setting that no installed extension has is refused by
      name.
- [ ] Script in an input is taken out, and an extension without `templates` draws none, the log saying
      so.
- [ ] A function called from an action runs once the action has accepted, is tried again as decided,
      and does not run where the action refused or threw; a test of each.
- [ ] On a workspace's site and in a preview it is held back and listed, and runs where `interceptIn`
      says it may.
- [ ] The type designer offers the installed extensions' fields for a form's type, with their settings;
      `crombolo types property add <form's type> postcode --type acme-forms/postcode` with its settings
      does the same; `crombolo extension show` lists an extension's fields and functions. Each command
      in the CLI reference and run by a test.
- [ ] Removing or turning off an extension names the forms using its fields, in Installed and from
      `crombolo extension`, which asks unless told `--yes`.
- [ ] `crombolo extension check` and `crombolo upgrade check` name a bundle declaring `forms`, what in
      it, and what to declare in its place; the site refuses to start it.
- [ ] An entry holding an extension's field reads, filters and exports with the extension removed.
- [ ] A test extension with one of each, end to end; `docs/forms.md`, `docs/extensions.md`,
      `docs/bundles.md`, `docs/extension-threat-model.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
