# 1104 — What each operation records is listed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1093

## Story

As a developer, I want one table of what every operation writes down about itself, so that an operation that tells the audit log and not the webhooks is seen and not found by a customer.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code.

An operation that changes content says so in several places. Each call can be left out: `943`, `1015`, `1025` and `1067` are each one that was. `1093` writes the operations on the three trees once, which is the place to say once what was done.

Read in the code of the 0.118.0 branch, nothing run.

**The records, and who writes each**

| Record | Written by |
| --- | --- |
| The audit log | The sinks in `packages/server/src/content-events.ts`, and `workspaceAuditSink` (`packages/content/src/operations.ts`), from `auditEntryFor`, `mediaAuditEntryFor` and `elementAuditEntryFor` |
| Webhooks and a site's `events` | The same sinks, as a row in the outbox, from `webhookFor`, `mediaWebhookFor` and `elementWebhookFor` |
| E-mail to those who follow a page | The same, from `notificationFor`. Going, if `1234` is decided so |
| The change that *Changes* lists and an undo reads | `recordInChange` in each sink. A publish writes its own (`recordChange`, `workspace-merge-run.ts`) |
| The back office's live events | `liveEventsFor` for pages. The router raises media's and the Library's |
| The caches | `appendCacheInstruction`, from `documents.ts`, `media-operations.ts`, `adapters/elements.ts`, `workspace-merge-run.ts`, `revert.ts` and `import.ts` |
| A page's history | `DocumentRepository`, as it writes a version |

**One premise is wrong.** `tests/writers-to-main.test.ts` lists routes (the Management API's ids, the back office's own, the remote's), not operations. Many routes are one operation. So the rows here are operations, and that test's routes are matched to them.

**What was seen, which starts the table**

- A publish raises page events for all kinds. `asMediaEvent` and `asElementEvent` turn them into media's and the Library's, and drop what they don't know. A Library item's order is one it drops, though the Library has no order.
- An undo at once and an import straight to Main raise **no event for an item** that was found: `revertRun` and `importBundle` write a cache instruction and their run. No webhook says which pages changed.
- A Library item made and then deleted in a workspace is in the log without its name: `workspaceElementEventSink` looks it up after it is gone, where the other sinks take it from the event.
- The Library's bin emptied names no item in the log, and media deleted by `crombolo recycle-bin empty` raises no webhook. Both are decisions of `1093`.

## What it waits for

`1093`, and with it `1119`. After `1119` people don't write to Main by hand, so much of `recordInChange` may have nobody who calls it. The list of records and the test are firm. The rows wait.

## To decide

Nothing. The gap that people can see is a decision of `1105`.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Once `1093` is in, read the sinks and the publish again,** and correct the table above.
2. **The rows.** Each method that writes of the operations of `1093` and of `DocumentOperations`, `MediaOperations` and `ElementOperations`; a publish; an undo, in a workspace and at once; an import; a change taken from another site; what goes from the bin by itself. Types, files, settings, words, members and people are not rows: one paragraph says who records those (`auditPlanFor`, `pluginAuditPlan` and the command line), as `docs/audit-log.md` has it.
3. **The test first:** `tests/operation-records.test.ts`, in two parts.
   - *What the code says.* For each type of event it calls the pure functions above and compares the answers with the doc's cells for the log, webhooks and live events. A type of event with no row fails: the test's list of types is held to the union by the type checker (a `Record` over the event's `type`).
   - *What is really written.* It does each operation once on a site, in a workspace and where it stays in Main, and once by a publish, and reads what was added to the audit log, the outbox, the changes, the cache instructions and the versions. It compares that with the doc's cells. This is what finds a call that was left out. It runs on SQLite and Postgres.
   - A method of an operations object that writes and has no row fails, and so does a route of `writers-to-main.test.ts` that is matched to no row.
4. **The table,** in `docs/architecture.md` under *Content writes*, heading *What each operation records*: a row for each operation, a column for each record, each cell with *in a workspace*, *in Main* and *by a publish* where they differ. Above it, the table of who writes each.
5. **Mark every gap** meant, with why, or not meant. The test reads the marks: a gap with none fails.
6. **Correct `1105`** and give it its size.

**How it is kept true.** By the test: the doc is what it compares with, so a new operation, a new event or a call left out fails until the table is right.

**What is risky.** The second part of the test could be slow. It makes one site and does the operations one after another on it, and reads only what each added.

**Size:** M, not S. The doc is an S, and the test that does each operation is the rest.

## Acceptance criteria

- [ ] A table in `docs/architecture.md` has a row for each operation of step 2, those of `938` among them, and a column for each record: whether it writes it, in Main, in a workspace and by a publish, and where in the code.
- [ ] `tests/operation-records.test.ts` failed first. It builds the same table from the pure functions and from what each operation writes, on SQLite and Postgres, and fails where the doc and the code differ.
- [ ] A new operation, a new type of event or a new route that writes fails the test until it is listed.
- [ ] Every gap is marked meant, with why, or not meant. Each not meant is a story or is named in `1105`.
- [ ] `1105` is given its size from the table.
- [ ] Nothing in `packages/` changes in this story, so the release notes don't name it.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and its test.
