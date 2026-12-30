# 1104 — What each operation records is listed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1093

## Story

As a developer, I want one table of what every operation writes down about itself, so that an operation that tells the audit log and not the webhooks is seen and not found by a customer.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

An operation that changes content says so in up to five places, each called from the operation's own code: the audit log, the events a site's code and webhooks hear, the change that *Changes* lists and an undo reads, what the caches are told, and a page's history. Each call can be left out. `943`, `1015`, `1025` and `1067` are each one that was.

`1093` writes the operations on pages, media and Library items once, which is the place to say once what was done.

## Acceptance criteria

- [ ] A table in `docs/architecture.md` has a row for each operation of `tests/writers-to-main.test.ts` and of the operations of `938`, and a column for each record: whether it writes it, in Main and in a workspace and at a publish, and where in the code.
- [ ] Every gap is marked meant, with why, or not meant. Each not meant is a story or is fixed in `1105`.
- [ ] A test builds the same table from the code and fails where the doc and the code differ, so a new operation is listed.
- [ ] `1105` is given its size from the table.
- [ ] Nothing else in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and its test.
