# 781 — The list of forms gives each form's key

**Epic:** J — Forms · **Priority:** should · **Size:** S · **Release:** 0.110.0
**Depends on:** 744

## Story

As someone writing a script or a tool against a site, I want the list of forms to say each one's key, so
that I can match a form to its entries and to the pages that show it without opening every form.

## Context

A suggestion from people who host Crombolo, made on 0.109.0, December 2026. A form's entries are kept
under its key, and a page's form picker stores the same value: the form's own `key`, or its alias where
it has none (`entryFormKey`, `packages/server/src/entry-forms.ts`; `listedPick`, `form-picks.ts`).

The remote protocol's list of forms gives it. The back office's (`listSiteForms`, `site-forms-api.ts`)
gives alias, file and path but no key, and nor does `crombolo forms list`. `crombolo forms show -o json`
gives it only where the form has one of its own.

## Acceptance criteria

- [x] `crombolo forms list -o json` gives `key` for each form: the value its entries are kept under, so
      its alias where it has no key of its own. The command's spec names it.
- [x] `crombolo forms show <alias> -o json` always gives the same `key`.
- [x] The back office's list of forms (`GET <plugin>/api/forms`) gives `key` on each row, null for a form
      that cannot be read, as its name is.
- [x] A test shows the key listed is the one the form's entries are found by and its picker stores, for a
      form with a key and one without.
- [x] What the commands print as text is unchanged.
- [x] The command line reference and the release notes say so.

## Implementation

`key` is `entryFormKey` in `forms list`, `forms show` and `listSiteForms`; the pickers use the same function now. Tests:
`tests/picked-forms-cli.test.ts` (listed, stored by a picker and found by, with a key and without),
`tests/new-forms.test.ts`.
