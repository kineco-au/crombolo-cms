# 764 — Deleting an entry deletes every copy of its answers

**Epic:** J — Forms · **Priority:** must · **Size:** S
**Depends on:** none

## Story

As someone who sent a form, I want my answers gone when the site deletes my entry, so that a request to
erase them is kept.

## Context

Found reading the code for story `752`, 2026-12-23, and not yet shown by a test. A form's handlers are
queued with a copy of the answers on each row (`form_handler_run.payload`, `form-submit.ts`), sensitive
ones among them, so that a form which stores no entries can still have handlers. Nothing deletes a row:

- `FormHandlerRepository.succeed` and `fail` change its state and keep its payload;
- `FormEntryRepository.remove` deletes `form_entry` and `form_entry_value` only;
- no job prunes the table.

So every answer sent to a form with a handler stays in the database, and `crombolo forms entries delete
--all-forms`, which the docs give for a request to delete someone's answers, leaves them there. They are
shown nowhere in the back office or by a command. Backups hold them too.

## Decisions

Proposed, following what background jobs do:

1. **A finished run gives up its answers at once,** keeping its row, its form, its handler and when.
2. **Deleting an entry deletes its runs,** a waiting one with them: it is not sent.
3. **A failed run** keeps its answers while its entry is there, and one with no entry for a week.
4. **At the upgrade** the runs already finished, and those whose entry is gone, are cleared.

## Acceptance criteria

- [ ] After an entry is deleted, from the Inbox, a command, a bulk delete and a hosted site, no table
      holds an answer of it; a test that looks in every table and fails before the fix.
- [ ] A finished run holds no answers; a failed one is cleared as decided.
- [ ] A waiting run whose entry is deleted is not sent.
- [ ] A migration clears what is there, undone in every test rewind, on a table of many rows.
- [ ] `docs/forms.md`, and the release notes under Security, saying that backups taken before still hold
      them.
- [ ] Tests on SQLite and Postgres.
