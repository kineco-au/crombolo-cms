# 764 — Deleting an entry deletes every copy of its answers

**Epic:** J — Forms · **Priority:** must · **Size:** S · **Release:** 0.109.0
**Depends on:** 746, 752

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

**In 0.109.0,** the maintainer's choice on 2026-12-23, and not in a release of its own before it. The
handlers' queue goes in that release, and story `752` deletes the copies it holds. What is left is that
the queue in its place does not do the same: an e-mail or a post sent in the background (story `746`), a
site's own handler made a job (story `751`), an extension's function (story `750`) and what runs on
approval (story `745`) each wait as a background job, with what they were given. A done job is kept a
week today, and nothing ties one to an entry.

## Decisions

Proposed:

1. **A job that is done gives up what it was given at once,** where that came from an entry, keeping its
   row, its name and when.
2. **Deleting an entry deletes what waits for it:** it is not sent.
3. **A failed one** keeps what it was given while its entry is there, so that it can be tried again, and
   one with no entry for a week.

## Acceptance criteria

- [ ] After an entry is deleted, from the Inbox, a command, a bulk delete and a hosted site, no table
      holds an answer of it; a test that looks in every table, with an e-mail, a post, a site's job and
      an extension's function each done, waiting and failed.
- [ ] The same after an upgrade from 0.108.0 with finished handler runs in the database (story `752`).
- [ ] A waiting job whose entry is deleted is not run.
- [ ] `docs/forms.md`, and the release notes under Security: what 0.108.0 and earlier kept, and that
      backups taken before still hold it.
- [ ] Tests on SQLite and Postgres.
