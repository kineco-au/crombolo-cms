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

- [ ] With one form chosen its entries are a table, as designed; with all forms the list is as
      today. A row opens the entry whole in the type's words, and back returns to the same page.
- [ ] Decision 7, with a test of each place for someone with the permission and someone without: the
      table, the mixed list, an open entry, a search that names a sensitive answer and finds nothing,
      the CSV, the commands, the live side, the temporary records and the card. The same for an entry
      whose form or field has since been deleted, which shows none of its answers that were
      sensitive.
- [ ] Two forms over one type, the member type and a form's own, list, filter and export apart, each
      by its name, and so does an entry that no form sent.
- [ ] Filters by form, state, language and what the answers say; *Export CSV* with a form chosen;
      a sensitive answer never in a row, an entry or an export for someone without the permission.
- [ ] Approve, reject, reopen and delete, each audited as today.
- [ ] The live side's Inbox shows the live site's entries the same way; a release without the new
      shape is said for the whole section, as today.
- [ ] `crombolo entries list|show|approve|reject|delete|export`, with `-o json`; in the CLI
      reference and run by a test, refusals included.
- [ ] Off the live site, an accepted entry is on the card ("Store an entry in <form>"), on the
      Temporary records tab under *Entries*, in `crombolo workspace records --kind entry`, and
      gone with the visit.
- [ ] Entries held before the upgrade list and open as before.
- [ ] A browser test of the list, an entry and an approval.
- [ ] `docs/forms.md`, `docs/workflows.md`, `docs/remote-protocol.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
