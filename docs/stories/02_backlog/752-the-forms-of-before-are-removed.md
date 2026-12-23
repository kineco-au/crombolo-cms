# 752 — The forms of before are removed

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 751

## Story

As a maintainer, I want everything of the old forms taken out once sites are converted, so that
there is one way to make a form and nothing left to keep right beside it.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Removed, with their tests, docs and words:

- **Definitions:** `form()` and the `.form.ts` format, `parse-forms.ts` and `validate-forms.ts`
  in `@crombolo/schema`, the fourteen field types, pages, groups, columns and `stepPages`.
- **The runtime:** `POST /crombolo/forms/<key>`, which only says the page has changed
  (story `751`), the
  form's token and signed cookie, `submitForm`, and `<Form>`'s `layout`, `layoutProps`, `components`
  and `className`. `<Form form>` stays, for a picked form (story `749`).
- **Handlers:** `sendEmail`, `sendToUrl` and `saveAsContent` as handlers, `formHandler`,
  `formValidator`, the `handlers/` folder and its checks, the handlers' queue, handler secrets, a
  bundle's `forms` (story `750`), and the deprecated workflow names.
- **The back office:** the forms designer, its Template tab, its handlers tree and editor, the forms
  overview. *New form* and the code editor take their place (story `747`).
- **Templates found by a form's alias** (`FormLayoutProps`, story `096`), which are forms now.
- **The command line:** `crombolo forms field|group|page|handler …`, and whatever of
  `crombolo forms update|remove` stories `741` and `747` do not keep.
- **Library forms' derived types** (`ensureFormLibraryTypes`), as story `749` decides.
- **The Delivery API's `forms/{key}`** in its old shape, as story `748` decides.

Kept: the entries store and its routes, the Inbox's entries on both sides, the entries'
permissions, files received with entries, the e-mail port and e-mail templates, the form picker,
and story `092`'s schedule for deleting entries.

To be checked in the code before planning: the full list, by reading every file under `packages`
with `form` in its name and every migration of the forms' own.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **Tables and columns no longer read** (handler names, handler secrets, the forms' place):
   dropped by a migration naming the release (proposed); or left, and dropped a release later.
2. **A site that still has a `.form.ts`:** taken with story `751`, 2026-12-23. Refused at start, naming
   the files and `crombolo upgrade check --fix`, as story `646` did for actions.
3. **The deprecated command names** (`crombolo forms entries …`, if story `744` renamed them):
   removed here or a release later.

Taken 2026-12-22: **the release.** Stories `740`–`753` all ship together in 0.109.0,
so there is no release in which both kinds of form work. Decision 1's second half and decision 3 are asked with that in mind.

## Acceptance criteria

- [ ] Nothing in `packages` reads a `.form.ts` but `crombolo upgrade check`, takes a post at
      `/crombolo/forms/`, signs a form's token or
      runs a handler; `tests/api-surface.test.ts` shows the exports gone.
- [ ] A site with a `.form.ts`, a `handlers/` folder or a bundle declaring the old types is refused
      at start as decided, and `crombolo upgrade check` says what to do.
- [ ] Every migration that drops something names the release it ships in and is undone in every
      test rewind.
- [ ] The removed commands are gone from the CLI reference; one that was renamed says its new name
      for as long as decision 3 keeps it.
- [ ] Entries, the Inbox, the picker and e-mail templates work as before; the full suite and the
      browser suite pass.
- [ ] No doc at the root of `docs/` describes the old forms; `docs/forms.md` describes what exists.
- [ ] The release notes list everything removed and what an operator must have done first.
- [ ] Tests on SQLite and Postgres.
