# 743 — An action stores an entry in one call

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 740

## Story

As a developer, I want to store what was sent as an entry with one call from any action, handing
it the posted form whole, so that I write no code to unwrap, convert and check each answer.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

`site().entries.store(type, form)` takes an action's `FormData`: it reads only what the type
declares, converts each answer by its property's kind (a number, a date, an unsent checkbox as
false, every value of a multiple choice, a file through the upload rules) and checks it as a form's
post is checked. `site().entries.store(type, values)` takes values a developer has reshaped.
`storeEntry(type)` is a whole action that does only this. Each answers with the entry or with
errors per field, in the shape an action returns.

A type that is not a form's needs its fields named, `{ fields: ['name', 'email'] }`, and is refused
without them. A posted field matching no property is ignored. The spam guards are `<Form>`'s: a
form written by hand gets the action's protection alone.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The names:** `site().entries.store`, `storeEntry`, and what a refusal is called
   (`stored.refused`).
2. **Off the live site:** the write goes to the visit's temporary records inside a wrapped
   action, and is real in an unwrapped one, as `site().members.register` is (proposed).
3. **A posted field matching no property:** ignored silently (proposed); or listed in the
   server's log at debug, to catch a mistyped input name.
4. **From the command line:** `crombolo entries add <type> field=value …` (proposed), for tests
   and imports.

## Acceptance criteria

- [ ] `site().entries.store` takes `FormData` and takes values, converts by each property's kind,
      and refuses with errors per field; a test of each kind of property and each refusal.
- [ ] Given `FormData`, only the type's properties are read; the action's own signed fields and any
      other posted field are left out of the entry.
- [ ] A type that is not a form's is refused without `fields`, and with them stores only those.
- [ ] `storeEntry(type)` is an action by its export, listed in the Actions tree.
- [ ] The entry is one of story `744`'s: in the Inbox, with its state, language and page.
- [ ] `crombolo entries add` stores one the same way, refusals included; in the CLI reference and
      run by a test.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
