# 1105 — An operation says once what it did, and every record is written from that

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1104

## Story

As someone who reads the audit log, hears a webhook or undoes a change, I want each to know of everything that happened, so that none of them is the one that was forgotten.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

`1104` lists what each operation records and where one is left out. Here an operation answers with what it did, in one shape, and the audit log, the events, the change, the caches and the history are each written from that answer in one place. A new operation then records everything or nothing, and a new kind of record is added once.

## Acceptance criteria

- [ ] Each operation of `1104`'s table answers with what it did in one shape, and no operation writes a record of itself any other way: a test fails where one does.
- [ ] Every gap `1104` marks not meant is closed, each shown by a test that failed first.
- [ ] What each record says is as it was, word for word, but for those gaps: the tests of the audit log, events, webhooks, *Changes*, undo and the caches pass unchanged.
- [ ] The supported API of events and webhooks is unchanged (`docs/api-contract.md`), and `bun run generate` changes nothing but what a closed gap adds.
- [ ] The pairs and the kept sequences of `938` and `1049` pass on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] `docs/architecture.md` says how an operation is added.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
