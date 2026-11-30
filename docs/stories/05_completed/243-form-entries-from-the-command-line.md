# 243 — Form entries from the command line

**Epic:** Q — A site from the command line · **Priority:** could · **Size:** M
**Depends on:** —

## Story

As a site owner, I want to list, export and delete form entries from the CLI,
so that a script can collect entries on a schedule, and a request to delete
someone's data does not need the back office.

## Context

Found 2026-11-02, reviewing the CLI's gaps. `crombolo forms new` writes a form,
and Forms → Entries lists entries and downloads them as CSV
(`<form>/entries`, `<form>/entries.csv` in `server/src/server.ts`), filtered
by Library form (story 239). The CLI has none of it. Deleting entries on a
schedule is story 092; this is deleting them on request.

## Decisions (2026-11-30)

- **One set of routes, local and hosted, as 240's.** The commands use new remote-protocol
  routes, `<api>/environments/{id}/form-entries…`, under a capability of their own,
  `form-entries`. On a local site the command runs them in an in-process server as the
  signed-in person; with `--profile` it calls the hosted site's. `--remote` became
  `--profile` with story 352.
- **The form permissions, not pull and push.** Since stories 349–352 the command line acts
  as a person with their own permissions:
  - listing and CSV need `Crombolo.FormEntry.Read`;
  - deleting needs `Crombolo.FormEntry.Manage`;
  - sensitive values are shown or exported only with `Crombolo.FormEntry.Sensitive`, as
    in Forms → Entries.
  
  A person's token works within the same grants. CI holds none, so it is refused.
- **Every deletion is audited, the back office's too.** One entry per deletion:
  category `content`, entity type `FormEntry`, action `Deleted form entries`, naming the
  form, how many, and their ids, never their values. There is no `forms` category, and
  adding one is outside this story. Today the back office's delete writes only a log line.
- **`--where` matches exactly, on one form or across all.**
  - `--where <field>=<value>` matches an entry whose field of that alias equals the value,
    ignoring case and the spaces around it, so an e-mail address matches however it was
    typed.
  - It is repeatable, and every one must match.
  - `<form>` names one form. `--all-forms` instead searches every form with a field of
    that alias, which is what a request to delete someone's data needs.

## Acceptance criteria

- [x] `crombolo forms list` also counts each form's entries, when the site has a database
- [x] `crombolo forms entries <form> [--library <path>] [--since <date>] [--until <date>]
      [--state <state>]` lists entries, paged; `--csv <file>` writes the same CSV as the back
      office, every entry, not only the first 10,000
- [x] `crombolo forms entries delete (<form> | --all-forms) (--id <id>… | --where
      <field>=<value>…)` deletes entries, `--dry-run` listing which, without deleting
- [x] `--profile <name>` on a hosted site, through the same routes a local site runs in
      process; listing and CSV need the form permission to read entries, deleting the one
      to manage them, sensitive values only with the one to see them; CI is refused
- [x] Every deletion audited, the back office's included; `-o json`; tests on SQLite and
      Postgres; the conformance check for `form-entries`

## Plan (2026-11-30)

1. **Deleting, in one place** (`packages/server/src/form-entries-delete.ts`, new):
   `deleteFormEntries(db, principal, { ids } | { formKeys, where }, { dryRun, source })`:
   - It finds the entries; a `where` is compared on each entry's values with
     `trim().toLowerCase()`.
   - It refuses an id that belongs to no form here.
   - In one transaction it removes them (`FormEntryRepository.remove`), and the uploads an
     entry holds, as the back office's delete does.
   - It writes the audit entry.
   - It answers `{ deleted: [{ id, form, at }] }`.

   The back office's `DELETE <plugin>/api/forms/entries/{id}` calls it, which gives that
   route its audit entry.
2. **Routes** (`packages/server/src/remote-form-entries.ts`, mounted from `remote.ts` like
   240's, with the capability `form-entries`):
   - `GET form-entries/forms`: each form, its Library forms, and its entry count
     (`FormEntryRepository.forms()`).
   - `GET form-entries/{form}?library&since&until&state&skip&take`: the back office's list,
     with sensitive values redacted as there (`redactSensitive`).
   - `GET form-entries/{form}.csv?library&since&until`: `entriesCsv` over every entry, read
     in pages of 1,000 so there is no 10,000 limit. It is refused, as the back office
     refuses it, when sensitive fields would be left out and the person may not see them.
   - `POST form-entries/delete { form | allForms, ids | where, dryRun }`:
     `deleteFormEntries`.
   - `{form}` is a form's alias or key. The permissions are checked as in the back office,
     and CI is refused at the top (`needs-person`).
   - The back office's own list and CSV code moves into a shared function the two routes
     call, so the two lists can't drift apart.
3. **The CLI** (`packages/cli/src/commands/forms/`):
   - `forms list` asks `GET form-entries/forms` where the site has a database, adding
     `entries` to each item and its line.
   - `forms entries/index.ts`, the list: `--library`, `--since`, `--until` and `--state`,
     and `--csv <file>`, which writes the CSV and says how many entries and where.
     `--profile` (`profileFlags`) throughout.
   - `forms entries/delete.ts`: `<form>` or `--all-forms`, and `--id` (repeatable) or
     `--where` (repeatable), one of each required. With `--dry-run` it lists what would
     go. Otherwise it deletes, and a terminal asks first unless `--yes`; with `-o json`
     there is no prompt.
   - Running the routes: 240's `support/` helper, in process here and through
     `connectSite` with `--profile`, after the capability check. Each command has
     `access: 'site'` and `section: 'forms'`. They are audited elsewhere, by the routes.
   - Generated reference: `bun run cli:spec` for `clispec.json` and `docs/cli/commands.md`.
4. **Conformance** (`packages/remote-conformance`): a `form-entries` check, skipped without
   the capability. It lists the forms, lists a form's entries and reads its CSV, and
   deletes nothing.
5. **Tests,** both dialects:
   - **`tests/form-entries-cli.test.ts`, locally:** `forms list` with counts; entries listed
     and filtered by Library form and date; the CSV matching the back office's byte for
     byte, and past 10,000 entries; a sensitive field hidden without the permission;
     `delete --id`, `--where` across one form and `--all-forms`, and `--dry-run` deleting
     nothing.
   - **`tests/form-entries-cli.test.ts`, hosted:** the same through `--profile`, read-only
     permission refused a delete, and a site without the capability refused by name.
   - **`tests/forms.test.ts` (or the entries test):** the back office's delete now
     audited.
6. **Docs:** `docs/forms.md` (entries from the command line, and the audit entry),
   `docs/remote-protocol.md` (the routes), `docs/cli/commands.md` (generated), and the
   release notes.

## Implementation

- **One place for entries** (`packages/server/src/form-entries-api.ts`):
  - `entryAccess` gives the three permissions.
  - `formEntriesCsv` is the back office's CSV over every matching entry, read in pages
    of 1,000.
  - `deleteFormEntries` takes ids, or forms and `where` (`entryMatches`, trim and case
    aside, spam included). With `dryRun` it only lists; otherwise it removes in one
    transaction and writes one audit entry: `content`, `Deleted form entries`, `FormEntry`,
    the forms, how many and the ids.
  - The back office's `DELETE …/forms/entries/{id}` and `…/{form}/entries.csv` call them.
- **Routes** (`packages/server/src/remote-form-entries.ts`, mounted in `remote.ts` with
  `server.ts`'s forms, resolver and types, capability `form-entries`):
  - `form-entries/forms`, `form-entries/{form}`, `form-entries/{form}/csv` and
    `POST form-entries/delete`.
  - CI is refused; the form permissions are checked as in the back office; a delete is
    refused below the `content` access level.
  - `{form}` is an alias or key, and `library` a Library form's key or name, or `none`.
- **The CLI:**
  - `forms entries` and `forms entries delete` (`commands/forms/entries/`) run through
    `support/form-entries.ts`'s `onFormEntries`. That opens `workSite` with `needsPerson`
    and checks the capability on a hosted site.
  - `delete` checks with a dry run first, then asks (`confirm`, `--yes`).
  - `forms list` counts entries from the site's own database, beside its pages and
    Library forms (`formUsage`).
  - The `forms:entries` topic is in `package.json`.
- **Conformance:** `form-entries` lists the forms, finds an unknown form not found, and
  refuses a delete naming nothing.
- **Tests:**
  - `tests/form-entries-remote.test.ts`, both dialects: counts; the list; the CSV equal to
    the back office's; an editor sees sensitive values hidden and is refused their CSV;
    deleting by id, by a field on one form and across forms, with a dry run first; the
    back office's delete audited; deleting refused without the permission.
  - `tests/form-entries-cli.test.ts`, a site folder: `forms list` counts, nobody signed in
    refused, listed, `--csv`, `delete --all-forms --where --dry-run`, refused without
    `--yes` and no terminal, deleted with `--yes`.
- **Docs:** `docs/forms.md` (the audit entry, the command line, the CSV),
  `docs/remote-protocol.md` ("Form entries"), `docs/cli/commands.md` (generated), the
  release notes.

### Changed from the plan

- **`forms list` counts from the site's database, not through the routes.** It reads the
  site's own files and database, as it did. A count is not the entries themselves, and it
  needs no sign-in.
- **The CSV route is `{form}/csv`, not `{form}.csv`,** so one route shape matches both.
- **With `-o json` and no terminal, a delete needs `--yes`,** as every command that asks
  does.
- **No hosted CLI test.** The hosted path is the same routes, tested over the protocol,
  and `workSite`'s hosted call, which other hosted tests cover.
