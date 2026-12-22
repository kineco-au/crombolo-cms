# 744 — Entries are keyed by their type and shown from it in the Inbox

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** the one after 0.108.0
**Depends on:** 740, 743

## Story

As an editor, I want what visitors sent listed and opened in the Inbox with the form's own labels,
so that reviewing entries is as it was, whichever way the form was made.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

The entries store stays (`form_entry`, `form_entry_value`, [`forms.md`](../../forms.md),
"Entries"), keyed by the type where it was keyed by the form; a converted form's type keeps the
form's key (story `751`), so entries already held stay where they are. Entries are never stored as
content.

The Inbox's *Form entries* (story `542`) is drawn from the type: the list's columns from its
properties, an entry opened read only with the type's labels and editors, sensitive answers held
back from anyone without the permission, approve, reject, reopen, delete and export as today. The
live site's entries stay on the live side (stories `545`, `547`, `548`).

Off the live site, an entry accepted inside a wrapped action is a temporary record of the visit, of
a new kind, *Entries* (stories `726`, `734`).

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The commands' name:** `crombolo entries …` (proposed), with `crombolo forms entries …` kept
   as a deprecated name for a release; or the old name kept.
2. **The table's names:** `form_entry.form_key` left as it is, holding a type's key (proposed);
   or renamed by a migration.
3. **Entries of a type since deleted:** listed under its last name with what was stored, as
   orphaned entries are today (proposed).
4. **The permissions:** today's Form entries and See sensitive answers kept as they are
   (proposed).
5. **Screens and words:** the list and an entry drawn from a type, and the *Entries* kind on the
   Temporary records tab. Needs a design board, approved in planning.

## Acceptance criteria

- [ ] An entry stored for a form's type, or for named fields of another type, lists in the Inbox
      with columns from the type, and opens read only with the type's labels and editors.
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
