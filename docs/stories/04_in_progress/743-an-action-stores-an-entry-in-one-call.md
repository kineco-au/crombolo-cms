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

- [x] `site().entries.store` takes `FormData` and takes values, converts by each property's kind,
      and refuses with errors per field; a test of each kind of property and each refusal.
- [x] Given `FormData`, only the type's properties are read; the action's own signed fields and any
      other posted field are left out of the entry.
- [x] A type that is not a form's is refused without `fields` and `name`, and stores only those
      fields, under that name.
- [x] It answers a `Result`: the entry's key and values, or 422 with errors per field, returned from
      an action as it is and shown by the page. A page's render is refused.
- [x] A posted field matching no property is named in the log in development, and never on a live
      site's.
- [x] A posted password is in no entry, and `password` in `fields` is refused.
- [x] The entry is one of story `744`'s: in the Inbox, with its state, language and page.
- [x] `crombolo entries add` stores one the same way, refusals included; in the CLI reference and
      run by a test.
- [x] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [x] Tests on SQLite. Postgres is run by CI on the push to `main`.

## Implementation

Described in [`forms.md`](../../forms.md), "Storing an entry from an action". Where it is:

- **`packages/render/src/site-entries.ts`**: `site().entries` as the site's code calls it. It says which
  type it was handed, lays the answers out by field and asks whether to intercept, in whatever process
  the code runs in; a port (`EntriesPort`) keeps the entry.
- **`packages/server/src/site-entries.ts`**: that port, `createSiteEntries`, for the site, a workspace's
  process and the command line alike: `entryFields`, `entryFormOf`, `entryTypeKey`, `HeldEntry`.
- **`interceptsHere`** (`packages/render/src/interceptable.ts`): the nearest rule's answer for an
  operation of Crombolo's own that no code wraps, and `listIntercepted`, which lists it in a tried
  action too.
- **`crombolo entries add`** (`packages/cli/src/commands/entries/`), over `POST form-entries/add`
  (capability `form-entry-add`).
- **`tests/site-entries.test.ts`, `site-entries.types.tsx`, `entries-cli.test.ts`** and one test in
  `form-entries-remote.test.ts`. No migration.

What a reader would not expect:

- **A definition handed over is the plain object its file exports,** with no alias and no kind, and for
  a built-in data type not even its editor. So it says its key, name and property names, and the type
  is found by those in the files (`typesSaid`). Two keyless types that say the same are refused.
- **`form_key` with a `name`** is the type's key, a dot and 24 characters of a hash, since the column
  holds 64 characters and two names over one type must list apart. No column names the type.
- **Definitions are read from the files** (`FormRegistry.definitions`), or from the workspace's copy in
  its own action (`workspaceDefinitions`), not from the database.
- **`schema/member-types/` is outside the components a snapshot copies,** so a type imported from there
  is named by where its file is on the site (`withTypesOutside`, `snapshots.ts`).
- **A site's rule that intercepts on the live site** covers an entry too, where it leaves the other
  `site()` writes of an action that is not wrapped alone.
- **In a job off the live site** there is no visit, so an intercepted entry is listed in the log and
  kept nowhere.
- **`withSiteWrites` carries the page a post came from** (`sent`): the form's `__return`, or for an
  island's call the referrer, on this site alone.

For the stories after it:

- **`741`**: `ACCOUNT` here is the account's fields without the password; `ACCOUNT_FIELDS` can take its
  place.
- **`742`**: `entry.accept()` can call the same port, with the form's own key and alias, and refuse with
  its `errors`. `crombolo components intercept` and `components list --actions` read what an action
  wraps, so they still say one that only stores has nothing intercepted, and the first refuses it.
- **`744`**: `entryTypeKey(form_key)` finds the type of an entry no form sent. Until then the Inbox
  shows one as it does a deleted form's, by its alias, its answers withheld without the permission.
  Nothing marks a stored answer as sensitive.
- **`749`**: `page_key` is filled for these alone, not by a form's file.
