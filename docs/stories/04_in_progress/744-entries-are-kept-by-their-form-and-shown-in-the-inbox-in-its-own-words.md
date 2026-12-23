# 744 — Entries are kept by their form and shown in the Inbox in its own words

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 743

## Story

As an editor, I want what visitors sent listed and opened in the Inbox with the form's own labels,
so that reviewing entries is as it was, whichever way the form was made.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

The entries store stays (`form_entry`, `form_entry_value`, [`forms.md`](../../forms.md),
"Entries"), keyed by the form as it is now (story `741`): its `key` where it has one, as a converted
form does (story `751`), else its alias. So entries already held stay where they are. Entries are
never stored as
content.

The Inbox's *Form entries* (stories `542`, `632`) is one narrow list of everything, an entry a line
of its answers, with the one chosen open beside it. An open entry names each answer by its field's
alias today; from here on by the type's own words. Sensitive answers are held back from anyone
without the permission, and approve, reject, reopen, delete and export are as today. The
live site's entries stay on the live side (stories `545`, `547`, `548`).

Off the live site, an entry is a temporary record of the visit (story `742`), of a new kind,
*Entries* (stories `726`, `734`).

## Decisions

Taken 2026-12-22, the first two asked on their own:

1. **A table once one form is chosen.** Its columns are the form's first four short answers, in its
   own order, then State and Received, newest first. Long answers, files and sensitive answers are
   never columns. A row opens the whole entry, with *Back to the list* keeping the filters and the
   page. With all forms, and everywhere else, the Inbox is the list it is today.
2. **A form over a type editors also use leaves an entry too,** kept, listed, filtered and exported by
   the form's own name, so that two forms over the member type are apart. Such a form has no
   approval, cap or minimum time, which are a form's type's. Deleting a member does not delete the
   entry their sign-up left, and the docs say so.

Settled from the code, told to the maintainer:

3. **The commands** are `crombolo entries …`; `crombolo forms entries …` still works, deprecated, for
   a release.
4. **The tables' names and the permissions** are as they are. An entry stored by
   `site().entries.store` (story `743`), which no form sent, is kept under its type's name, or the
   `name` given.
5. **An open entry shows its answers as text,** as today, in the type's words, and not in the type's
   editors, which read worse when they cannot be changed.
6. **Entries of a form or a type since deleted** are listed under its last name with what was stored.
7. **A sensitive answer is never displayed to someone without See sensitive answers** (the
   maintainer's condition on the design). To them it is *Withheld* in an open entry and is in no
   list, search, export, temporary record, card, log or e-mail. In a table or a list it is shown to
   nobody, the permission held or not: it is read only in the open entry. A field newly marked
   sensitive is held back in the entries stored before it was.

## Design

"One form's entries are a table" and "An entry opened from the table", on the board "Forms rework:
screens for 0.109.0" (https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z). Approved 2026-12-22,
with decision 7. The *Entries* kind on the Temporary records tab is a toggle like the others there
(story `734`).

## Acceptance criteria

- [x] With one form chosen its entries are a table, as designed; with all forms the list is as
      today. A row opens the entry whole in the type's words, and back returns to the same page.
- [x] Decision 7, with a test of each place for someone with the permission and someone without: the
      table, the mixed list, an open entry, a search that names a sensitive answer and finds nothing,
      the CSV, the commands, the live side, the temporary records and the card. The same for an entry
      whose form or field has since been deleted, which shows none of its answers that were
      sensitive.
- [x] Two forms over one type, the member type and a form's own, list, filter and export apart, each
      by its name, and so does an entry that no form sent.
- [x] Filters by form, state, language and what the answers say; *Export CSV* with a form chosen;
      a sensitive answer never in a row, an entry or an export for someone without the permission.
- [x] Approve, reject, reopen and delete, each audited as today.
- [x] The live side's Inbox shows the live site's entries the same way; a release without the new
      shape is said for the whole section, as today.
- [x] `crombolo entries list|show|approve|reject|delete|export`, with `-o json`; in the CLI
      reference and run by a test, refusals included.
- [x] Off the live site, an accepted entry is on the card ("Store an entry in <form>"), on the
      Temporary records tab under *Entries*, in `crombolo workspace records --kind entry`, and
      gone with the visit.
- [x] Entries held before the upgrade list and open as before.
- [x] A browser test of the list, an entry and an approval.
- [x] `docs/forms.md`, `docs/workflows.md`, `docs/remote-protocol.md` and the release notes.
- [x] Tests on SQLite.
- [x] Postgres is run by CI on the push to `main`.

## Implementation

Described in [`forms.md`](../../forms.md), "Entries". Where it is:

- **`packages/server/src/entry-forms.ts`**: `EntryForms`, the form an entry is of, whichever way it was made,
  and all that follows from it: `heldBack`, `shownAnswers`, `searchFor`, `entryColumns`, `saysOf`. The Inbox,
  the back office's and the live side's routes, the command line's and the received files go through it, in
  place of a form's file.
- **The mark**: `FormValueToStore.sensitive`, said by `checkAnswers` and `validateSubmission`, and stored by
  `FormEntryRepository` in `form_entry_value.sensitive`. **Migration 159** (`MarkSensitiveAnswers`), null
  where nothing says.
- **`inbox-entries-table.js`**, `crombolo-inbox-item`'s `whole`, and `form-entries-words.js` for dates, boxes
  and when an entry came. `isTable` says when the list is a table.
- **`crombolo entries list|show|approve|reject|delete|export`**; the four `forms entries` commands are thin
  ones over them, with `sayDeprecated`.
- **Capabilities**: `form-entry-reads` for the commands, `form-entries-worded` for another site's Inbox, which
  is what an older live site lacks and is told of.
- **`tests/entries-by-form.test.ts`, `form-entries-words.test.ts`, `browser/entries.browser.ts`**, and more in `form-entries-cli.test.ts`,
  `form-entries-approvals.test.ts` (two sites), `sensitive-answers.test.ts` and
  `tests/browser/workflow-section.browser.ts`.

What a reader would not expect:

- **A list withholds a sensitive answer from everyone,** so its value is `redacted` in JSON too, for someone
  with the permission. A search still finds an entry by one for them, as story `758` left it.
- **An answer stays sensitive once its field is unmarked,** as it was given under that promise. It reads
  *Withheld* in the field's own column.
- **A deleted form's answers that were marked not sensitive are shown,** which story `758` withheld for want
  of knowing. Its files are not links: nothing says which answers were files, and text a visitor typed must
  not serve one.
- **Its columns are judged by the entries on the page,** and its CSV is still 404, so the Inbox offers none.
- **Entries of a member, page or block type kept under a name** have for columns and CSV only the fields they
  hold, as nothing stores which were named.
- **A type and a form of one alias**: by alias the commands find the form; the type's own entries are found by
  key or by name.
- **oclif parses by a command's own `args`,** never those it inherits.

Left as they were:

- **Received files** (story `548`) lists a sensitive field's file to someone with the permission, by its name.
- **`--all-forms` looks in no deleted form,** as before; one is searched by its name.

For the stories after it:

- **`742`**: nothing to do for the mark, as `checkAnswers` gives it. An entry's `form_key` is
  `form.key ?? form.alias` as written, and its `form_alias` the form's alias.
- **`745`**: `EntryForm.reviewed` is false for a component: `componentEntryForm` is where `requiresApproval`
  goes, and with it the table's *Waiting*, *For you* and the count. The opened entry's `#entry` in
  `inbox-item.js` has the place for a failure.
- **`749`**: `list` in `remote-form-entries.ts` and `ENTRY_FILTERS` are where a page's filter goes.
- **`752`**: `writtenEntryForm` goes with the form's file.
