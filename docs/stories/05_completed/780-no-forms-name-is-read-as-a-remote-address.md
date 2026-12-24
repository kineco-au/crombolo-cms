# 780 — No form's name is read as a remote address, and the remote checks cover entries and jobs

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 744, 751

## Story

As someone running a site, I want every form's entries to be read from another machine whatever the
form is called, and a host that offers this to be checked for it, so that a command never lists or
exports the wrong thing.

## Context

Two suggestions from people who host Crombolo and implement its remote protocol, made on 0.109.0,
December 2026, and read against the code since.

**Names.** The protocol has a form's alias where it also has words of its own
(`packages/server/src/remote-form-entries.ts`, `docs/remote-protocol.md`), so some aliases are taken
for something else:

| A form called | What happens |
|---|---|
| `forms` | `form-entries/forms` lists the site's forms, not its entries, and so does its CSV |
| `entry` | `form-entries/entry/csv` is read as the entry whose id is `csv`, so an export is not found |
| `delete`, `state`, `retry` | those addresses take only a `POST`, so reading either is refused (405) |

`add` and `all` do not clash: `add` is only taken by a `POST`, and `all` only before `/list`. A form
reached by its key is not affected. The suggestion named `entry` and `all`; this is what the code does.
`default` is refused as a form's name already (`newSiteForm`).

**Checks.** `@crombolo/remote-conformance` calls the routes of each capability a remote names, but not
those of `form-entry-reads` (story 744) or `background-job-drops` (story 751). A remote may name either,
answer neither, and pass.

## Decisions

Taken 2026-12-24.

1. **The names are refused, and the addresses stay as they are.** Moving the routes under a prefix no
   alias can have would break every host and command line of 0.109.0.
2. **A form already called one of them is refused too** (asked): the site does not start, and is told
   which form and what to run. (A form that cannot be read stops only the pages that show it, so this is a check of
   its own at start.) A warning, and saying nothing,
   were offered and not chosen.
3. **Its old name becomes its key** (asked). Entries of a form with no key are kept under its alias, and
   a page's picker stores the same, so a plain rename would leave both behind. `crombolo upgrade check
   --fix` renames the file and writes the old alias in it as the form's `key`; nothing in the database
   changes. A `key` is a UUID today, so one of these words is allowed there too. Moving the entries by a
   migration, and leaving it to be done by hand, were offered and not chosen.
4. **`add` and `all` are refused the same way** (asked), though they do not clash on a Crombolo site, so
   that there is one rule and a host that matches by pattern has no order to choose. Refusing them for
   new forms alone, and allowing them, were offered and not chosen.

By default, unless the build finds a reason against:

- The words are compared whatever their case, as files are.
- The new name is the old one with `Form` after it, `stateForm`, or the next free one with a number.
- A form that has a key of its own keeps it, and only its name changes.

## Acceptance criteria

- [x] `crombolo forms new` and *New form* refuse `add`, `all`, `delete`, `entry`, `forms`, `retry` and
      `state`, whatever the case, and say to choose another name.
- [x] One list of those words serves every refusal, and a test fails when a route under `form-entries/`
      gains a word that is not in it.
- [x] A site with a form already called one of them does not start; the message names the file and
      `crombolo upgrade check --fix`. `components check` and `upgrade check` report it, and saving one in
      the back office is refused.
- [x] `crombolo upgrade check --fix` renames the file and what it exports, writes the old alias as its
      `key` where it has none, and changes every import of it in the site's components. What it can't
      change is left whole, with what to write.
- [x] After it, a test shows that the form's entries from before are listed under it in the Inbox and by
      `crombolo entries list`, a new one joins them, a page that picked the form still draws it, and an app
      that asks for it by the old name still gets it.
- [x] A `key` that is neither a UUID nor one of those words is refused as it is today.
- [x] The conformance suite, for a remote that names `form-entry-reads`: lists every form's entries and
      checks the shape, reads one in full where there is one, and expects 404 `not-found` for an unknown
      entry.
- [x] For a remote that names `background-job-drops`: dropping an unknown job answers 404, and one that
      is not waiting is refused. It drops no job that waits.
- [x] A remote that names either and does not answer it fails, with a test of each; one that names
      neither passes, the check skipped.
- [x] `docs/remote-protocol.md`, `docs/forms.md` and the release notes say so, and the upgrade notes tell
      an operator what to run first.

## Implementation

- `packages/core/src/form-names.ts` holds the list (`TAKEN_FORM_NAMES`) and what reads a file's path for one. The words
  `remote-form-entries.ts` compares with are typed by it, so a new one there does not compile until it is listed.
- Refused by `siteFormsAmong` (`components check`, bundles), `newSiteForm`, the components' file port
  (`adapters/form-file-port.ts`, in Main and in a workspace), `loadBundle` and `unpackChange`, and at start by
  `refuseFormNames` (`form-names.ts` in `@crombolo/server`). `crombolo upgrade` refuses before anything is changed.
- `packages/cli/src/support/upgrade-form-names.ts` plans and writes the rename, after the forms of before are converted.
  Taken as defaults: what a form exports keeps its name where something takes it other than by name (`import()`,
  `import * as`); an open workspace that changes such a form stops `--fix`, as it does for the forms of before; two
  forms of one of these names, in two folders, are left to be renamed by hand.
- After a rename, `form-entries/state` still answers as the protocol's own address: a client asks by the new name.
- The conformance checks are `form-entry-reads` and `background-job-drops`. The second tries to drop only a job that has
  succeeded, which never waits again.
- Tests: `tests/form-names.test.ts`, `tests/remote-conformance.test.ts`. On SQLite; Postgres is CI's.
