# 743 — An action stores an entry in one call

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** 0.109.0
**Depends on:** 740

## Story

As a developer, I want to store what was sent as an entry with one call from any action, handing
it the posted form whole, so that I write no code to unwrap, convert and check each answer.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

`site().entries.store(type, form)` takes an action's `FormData`: it reads only what the type
declares, converts each answer by its property's kind (a number, a date, an unsent checkbox as
false, every value of a multiple choice, a file through the upload rules) and checks it as a form's
post is checked. `site().entries.store(type, values)` takes values a developer has reshaped.
Each answers as every other `site()` call does, with the entry or with errors per field.

A type that is not a form's needs its fields named and a name for its entries (story `744`),
`{ fields: ['name', 'email'], name: 'Trade sign-up' }`, and is refused without them. A posted field
matching no property is ignored. The spam guards are `<Form>`'s: a
form written by hand gets the action's protection alone.

## Decisions

Taken 2026-12-22:

1. **No `storeEntry` shortcut.** The call answers a `Result`, as every `site()` call does, and a
   refusal may be returned from an action as it is, so an action that only stores is one line:

   ```ts
   export const callback = (form: FormData) => site().entries.store(callbackRequest, form)
   ```

2. **Off the live site** (with story `742`): the entry is always the visit's temporary record, in a
   wrapped action or not, unless the site's `interceptIn` performs there.

Settled from the code, told to the maintainer:

3. **A posted field matching no property** is left out, and in development the log names it.
4. **The type's own rules apply:** `maxEntries`, approval (story `745`) and the upload rules.
5. **A password is never stored,** posted or named in `fields`.
6. **From** an action, a route, a job or an event handler. A page's render is refused, as for every
   other write.
7. **On the command line:** `crombolo entries add <type> field=value …`.

## Acceptance criteria

- [ ] `site().entries.store` takes `FormData` and takes values, converts by each property's kind,
      and refuses with errors per field; a test of each kind of property and each refusal.
- [ ] Given `FormData`, only the type's properties are read; the action's own signed fields and any
      other posted field are left out of the entry.
- [ ] A type that is not a form's is refused without `fields` and `name`, and stores only those
      fields, under that name.
- [ ] It answers a `Result`: the entry's key and values, or 422 with errors per field, returned from
      an action as it is and shown by the page. A page's render is refused.
- [ ] A posted field matching no property is named in the log in development, and never on a live
      site's.
- [ ] A posted password is in no entry, and `password` in `fields` is refused.
- [ ] The entry is one of story `744`'s: in the Inbox, with its state, language and page.
- [ ] `crombolo entries add` stores one the same way, refusals included; in the CLI reference and
      run by a test.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
