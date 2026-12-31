# 1105 — An operation says once what it did, and every record is written from that

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1104

## Story

As someone who reads the audit log, hears a webhook or undoes a change, I want each to know of everything that happened, so that none of them is the one that was forgotten.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code.

`1104` lists what each operation records and where one is left out. Here an operation answers with what it did, in one shape, and each record is written from that answer in one place. A new operation then records everything or nothing, and a new kind of record is added once.

Read in the code of the 0.118.0 branch, nothing run. **Half of this is there already.** An operation answers with an event, written in its own transaction by a sink, and what the log, a webhook and the back office are told are pure functions of the event. What is not so:

- There are three sinks for Main and two for a workspace, each with its own order of records (`content-events.ts`, `workspaceAuditSink`).
- The caches are told by the operations and the repository, not from the event.
- The change is written from the event for a write by hand, and by the publish itself for a publish (`recordChange`).
- `revertRun` and `importBundle` raise no event for an item that was found.
- From item 11 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md): "one item for each path" is written five times and behaves in three ways, and a page's row in a change is made from its marks in eight places, four of them in `workspace-merge-run.ts`. And a parent's order is recorded from its first 10,000 children in three places, and from all of them in another.

## What it waits for

`1104` for the table, and through it `1093` and `1119`. After `1119`, the parts of the sinks for a person's write to Main by hand (`recordInChange`, `recordSkipped`, `tellPassedOver`) may have no caller. An import into a site with content is a published change by then (`1120`, `1222`), and raises what a publish does. Steps 2 to 4 are firm. Steps 5 to 8 wait for the table.

## To decide

### Whether an undo at once says what it did to each item

After `1119` nearly every undo is a change that is published, and a publish raises an event for each item. An administrator's undo at once stays, for a change that holds a member type or a workflow. No event for its items was found in the code, so a system that clears a CDN from `Crombolo.ContentPublish` doesn't hear of it.

| | Means | For | Against |
|---|---|---|---|
| **A, it raises them, as a publish does** | A webhook and an entry in the log for each page, media and Library item put back, moved or removed | What listens is right after every way that Main changes | More entries in the log for such an undo, and deliveries that weren't sent before |
| **B, as it is** | The log has the undo, and not each item | Nothing changes | The one way to change Main that doesn't say what changed |

I recommend A, in the release notes. An undo with `site revert` of an earlier release's import does the same, as it is the same code.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Once `1104` is in, read its table** and correct this plan and its size.
2. **Tests first.** `tests/operation-records.test.ts` (`1104`) is the frame. For each gap marked not meant, its cell in the doc is corrected, and the test fails. Before anything moves, a test holds a payload of each webhook and an entry of each log action word for word, where none does.
3. **One collector for what a change holds,** in `packages/data/src/change-items.ts`: one item for each path, the first *before* and the last *after* kept. It is a function of a list, with a table of cases. The five copies and the eight that make a row use it. The three behaviours are looked at first: where one is a fault it gets a skipped test and a story. An order is recorded from all of a parent's children everywhere, which mends the 10,000: that one has a test that fails first.
4. **One shape for what was done:** `Did`, in `packages/content/src/did.ts`. It is the event of `1093` with what each record needs in it and nothing read again: the item's name, its kind, where it was, its marks before and after, and where it was done (Main, a workspace, a publish).
5. **One writer:** `recordDid(tx, did, actor, where)`, in `packages/server/src/records.ts`. It asks `recordsOf(did, where)`, which is pure and answers the rows for the log, the outbox, the change, the caches and the back office's live events, and then writes them, in the order they are written now. The sinks become that, one at a time, each a commit: a workspace's, media, the Library, pages.
6. **The caches** are told from it, and the calls in `media-operations.ts` and `adapters/elements.ts` go. Those in the repository stay for what is no operation, named in the table.
7. **The publish, then the undo at once,** answer with a list of `Did` and hand it on. `recordAll` stays: a large publish writes its records together.
8. **`tests/records-once.test.ts`** reads the source, and fails where anything else in the operations, the publish or the undo writes to the audit log, the outbox or the cache instructions for an item. A list names what may, each with why.

**What is risky, and how it is tried**

- An event is written as the page stood at that moment in the publish (`later` and `flush`): before it moves or goes. What `Did` carries is read then, and the order of the outbox is compared before and after in a publish that saves, moves and deletes one page.
- A page's history is a version, written by the repository with the page. It stays there. The table says so.
- Speed: a publish of thousands of pages, by the large benchmark.
- An older server beside reads the same rows, as their shapes don't change. A `beside` run tries it.

**Size:** L until `1104` says. If the publish is more than expected, step 3 can be a story of its own, first: it needs nothing of `1093`.

## Acceptance criteria

- [ ] Each operation of `1104`'s table answers with what it did in one shape, and no operation writes a record of itself any other way: a test fails where one does.
- [ ] What is recorded is a function of what was done, with a table of cases. No function of 150 lines or more has arrived or grown.
- [ ] Every gap `1104` marks not meant is closed, each shown by a test that failed first.
- [ ] The decision is recorded here with the maintainer's answer and built so.
- [ ] One item for each path in a change is written once, and an order is recorded from all of a parent's children, shown by a test that failed first.
- [ ] What each record says is as it was, word for word, but for those gaps: the tests of the audit log, events, webhooks, *Changes*, undo and the caches pass unchanged on SQLite and Postgres.
- [ ] The supported API of events and webhooks is unchanged (`docs/webhooks.md`, `docs/api-contract.md`), and `bun run generate` changes nothing but what a closed gap adds.
- [ ] The pairs and the kept sequences of `938` and `1049` pass on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] A server of the release before, beside this one, sends and reads what this one writes. There is no migration.
- [ ] `docs/architecture.md` says how an operation is added and how a record is, and the release notes name each gap closed that people can see.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
