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

- [x] After an entry is deleted, from the Inbox, a command, a bulk delete and a hosted site, no table
      holds an answer of it; a test that looks in every table, with an e-mail, a post, a site's job and
      an extension's function each done, waiting and failed.
- [x] The same after an upgrade from 0.108.0 with finished handler runs in the database (story `752`).
- [x] A waiting job whose entry is deleted is not run.
- [x] `docs/forms.md`, and the release notes under Security: what 0.108.0 and earlier kept, and that
      backups taken before still hold it.
- [ ] Tests on SQLite and Postgres. Pass on SQLite; Postgres is CI's to run.

## Implementation

Described in [`forms.md`](../../forms.md#deleting-an-entry-story-764), "Deleting an entry". Where it is:

- **Migration 161, `AddEntryWork`:** `job.work`, the piece of work a job is of, and `entry_work`, the entries that
  work was about. It follows 752's 160.
- **`packages/data/src/repositories/entry-work.ts`** and `jobs.ts`: `enqueue({ of })`, `tie`, `workOf` and `pruneWork`;
  `succeed` empties a job that has a `work`, and `claimNext` drops one whose entry is gone.
- **`FormEntryRepository.remove`** deletes the entry, its jobs and the e-mails a tester was shown of it, so every way to
  delete one does; `takeBack` is for a post refused after `accept()`, and leaves the jobs.
- **`packages/server/src/entry-work.ts`**, `EntryWork`: which entries what is queued now goes with. Every `HeldSends`
  has one, so an action, a route and a job do; `site().jobs.enqueue`, a job's own `enqueue` and `queueSends` ask it.
- **`deleteFormEntries`** (`form-entries-api.ts`) deletes the uploads, first.
- **`tests/deleted-entries.test.ts`**, over `tests/support/every-table.ts`, which finds a word in every table there is,
  as `handler-runs-emptied.test.ts` does too.

What a reader would not expect:

- **A tie is to the work, not from job to entry.** An action may queue a job before it accepts, and that job others: with
  one id for all of them, the entry kept later is one row, and nothing is left untied by a crash between the two.
- **A job queued before a route or a job stored its entry** has no `work` yet, as most never come to one. It is given
  it as the entry is stored (`tie`), and emptied then where it has run already.
- **A job's work is read from its own row** each time it queues something. A row that has gone means that its entry was
  deleted while it ran, so nothing it asks for is queued; its `enqueue` still answers an id, as if the job had been
  queued and then deleted.
- **The claim looks again.** On Postgres an entry deleted as its job is being queued is seen by neither, so a job
  whose entry is gone is dropped as it is claimed, or by the runner's pass each minute.
- **Several entries in one request** are several people's, but in a form's post they are one's. So a route that imports
  has each send go with the entry it names, and only what names none with the first deleted.
- **An upload is left where anything else names it,** as an answer is a visitor's own text and may be the
  address of any file. That looks through every version of every page, once for each file.
- **What a failed job said is not in the audit entry of its retry,** where it has a `work`: the audit outlives the entry. Nor is the name of an
  entry's file that another site adds to its Media (`remote-received.ts`): only a sensitive one was left out.
- **The log still has it,** where the site's own code throws an error that quotes an answer.

For the stories after it:

- **`092`**: `deleteFormEntries`, or `FormEntryRepository.remove` with the uploads, is all a schedule has to call.
- **`765`**: `FormEntryRepository.remove` deletes an entry's handler runs of 0.108.0 too, one that waits among them
  (`FormHandlerRunRepository.removeOf`), and goes on without it once the table is dropped. One a server on 0.108.0 is
  running is left to it, and goes with the hourly pass.
