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

What the code holds of them, read 2026-12-23. **Goes whole:** `forms.ts` and `form-library.ts` in
`core`; `parse-forms.ts`, `validate-forms.ts`, `form-edit.ts` and `forms.ts` in `schema`; `form-handlers.ts`,
`form-handler-secrets.ts` and `form-library-types.ts` in `data`; `form-submit.ts`, `form-handlers.ts`,
`form-types.ts`, `form-site-code.ts`, `form-components.ts` and `form-component-files.ts` in `server`;
`forms.ts` in `render`; `form-template-view.js`, `form-type-note.js`, `forms-handlers.js`,
`forms-layout.js` and `forms-overview.js` in the back office; `forms field|group|page|handler` and
`form-edit.ts` in the CLI. What stories `740`–`749` build on is moved out first: conditions and choices
from `core`, the visitor's script from `form-script.ts`, words from the dictionary. **Stays:** the entries
(`form-entries*.ts`, `form-files.ts`, `remote-form-entries.ts`), `form-picker.js`, and every migration,
as history.

## Decisions

Taken 2026-12-23:

1. **The old tables are emptied now and dropped in 0.110.0** (story `765`). Asked on its own: dropping
   them now was offered and not chosen, as a server still on 0.108.0 reads them, and the release would
   have been a breaking one.
   - `form_handler_run` holds a copy of the answers each handler was given. The upgrade deletes its rows,
     none being left to run (story `751`), and until 0.110.0 a daily pass deletes any that a server on
     the release before adds and has finished with.
   - `form_handler_secret` keeps its sealed values until it is dropped, as a server on the release
     before sends with them.
   - `content_type.form_key` goes with them. `form_entry.library_key` stays: entries from before are
     filtered by it (story `749`).

Settled, told to the maintainer:

2. **A site that still has a `.form.ts`** is refused at start, naming the files and `crombolo upgrade
   check --fix` (story `751`).
3. **`crombolo forms entries …`** works in this release, deprecated, for `crombolo entries …` (story
   `744`), and goes in 0.110.0 with story `765`.
4. **`formAction`,** exported today as a form's address, is story `742`'s function. The old one's users
   get a type error, and the release notes say so.
5. **All of `740`–`753` ship in 0.109.0,** so no release has both kinds of form.

## Acceptance criteria

- [x] Nothing in `packages` reads a `.form.ts` but `crombolo upgrade check`, takes a post at
      `/crombolo/forms/`, signs a form's token or runs a handler; `tests/api-surface.test.ts` shows the
      exports gone.
- [x] A site with a `.form.ts`, a `handlers/` folder or a bundle declaring the old types is refused at
      start, and `crombolo upgrade check` says what to do.
- [x] After the upgrade no table holds a copy of an entry's answers but the entries' own; a test that
      looks for an answer in every table. A row added since by a server on 0.108.0 is run by that server
      and then deleted.
- [ ] The migration is an expand, names the release it ships in and is undone in every test rewind; the
      release's `migrations` stays `compatible`, and the `beside` jobs pass.
- [x] The removed commands are gone from the CLI reference, and one that is asked for says what to use.
      `crombolo forms entries` works and says its new name.
- [ ] Entries, the Inbox, the picker, received files and e-mail templates work as before; the full suite
      and the browser suite pass.
- [x] No doc at the root of `docs/` describes the old forms; `docs/forms.md` describes what exists.
- [x] The release notes list everything removed and what an operator must have done first.
- [ ] Tests on SQLite and Postgres: SQLite passes; Postgres, the full suite, the browser suite and the
      `beside` jobs are run with the release.

Not ticked: the `beside` jobs, the full suite, the browser suite and Postgres run in CI at the release.

## Implementation

**The conversion has a reader of its own.** `packages/cli/src/support/upgrade-forms/` holds what reads and writes a
`.form.ts` (`form-file.ts`, `parse-form-file.ts`, `read-form-file.ts`, `write-form-file.ts`), and nothing else in
`packages` does. `crombolo upgrade definitions`, for a site of 0.92, still writes `.form.ts` files, which
`upgrade check --fix` then converts.

**What a converted form is held to is recorded.** `tests/fixtures/forms-before/*.json` is what 0.108.0's code drew,
kept, refused and sent for the forms of `upgrade-forms-behaviour` and `upgrade-forms-sends`, taken in the commit before
it went. The conversion's results are compared with those.

**Migration 160** (`handler-runs-emptied.ts`) deletes the runs that are finished and leaves one waiting or running,
which only a server on 0.108.0 can have queued since the upgrade was checked, and will run.
`runHandlerRunsUpkeep` (`jobs.ts`) deletes it once it has: hourly, with the other clean-up, for decision 1's daily pass.

**Kept, that this story says goes:** `POST /crombolo/forms/<key>` answers a page open since before 0.109.0 with story
`751`'s "This page has changed" (its decision 2), and does nothing else. `crombolo forms remove` stays over the new forms (`747`).

**Removed, that it does not list:**

- `form-files.ts` in `server`, named under "Stays": it wrote `.form.ts` files, and held none of the entries;
- `ValidateOptions.componentAliases` and the check of a handler's template by it;
- the merge's *form field with entries* (`form-field-entries-orphaned`): a form's field is a property, and one taken away
  is accepted by name as any is;
- `tree-move` for forms and `moveDefinition`, as what draws a form imports its file;
- the endings the file tree left out, of which `.form.ts` was the only one.

**A bundle's form.** A picked form is carried by a site bundle alone, with the modules it imports, as an extension's
components are not the site's.
