# 1097 — Work cut short is noted in one journal and finished by one runner

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1096

## Story

As someone who runs a site, I want whatever a stopped server left half done to be finished by the next one within a minute, and listed in one place until it is, so that I never find a site with its database at one point and its files at another.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1096` lists the work. This story builds the journal and its runner, and puts the two that have no note today on it first:

- **Saving, deleting or moving a type** puts its files back when a write fails, from memory alone (`savedWhole`, `1005` and `1008`). A server killed partway leaves half of it.
- **What follows a publish,** such as an approval carried over, waits in memory until it is done (`follow` and `finish` in `node-operations.ts`, `1000`).

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`).

**The journal.** A table: the kind of work, its steps and which are done, the server that has its files, and when it was last touched. A note is written in the transaction of its work, so it is there exactly when the work is. Each kind of work registers its steps, and each step bears being done twice.

**The runner.** As a server starts and each minute, it takes the notes whose owner is gone (`work-mark.ts`) and finishes each, or takes it back. A server that hasn't the files says so and leaves the note for the one that has.

**The restore's marker stays a file** (`.restoring.json`, `952`): a restore replaces the database, so nothing in it can say that one is under way.

## Acceptance criteria

- [ ] A migration adds the journal's table, with `release: '0.118.0'`, and is undone wherever the tests rewind one.
- [ ] A note is written in the transaction of its work and is gone once its last step is done. A test fails for a note written outside one.
- [ ] The runner finishes or takes back each note whose owner is gone, as a server starts and each minute, on SQLite and Postgres. Two servers that start together finish a note once.
- [ ] A server that hasn't a note's files leaves it and says which server has them, in the log and in `crombolo health`.
- [ ] Saving, deleting and moving a type, in Main and in a workspace, are noted. A server killed at each of their stop points leaves the type whole or not changed once another has started.
- [ ] What follows a publish is noted, and is done after the server that published has stopped.
- [ ] `crombolo health` lists what the journal holds under “Work cut short”, with the restore's marker and, until `1098` and `1099`, the notes kept elsewhere.
- [ ] A server of 0.117.0 beside one of 0.118.0 is not disturbed by the table, shown by the `beside` jobs.
- [ ] `bun run test:stops` stops a server at random in the two kinds of work, and a run of five minutes on each database finds nothing.
- [ ] `docs/architecture.md` says how a kind of work is put on the journal, and `docs/operations.md` what a person does about a note that stays.
- [ ] No new `crombolo` command: `crombolo health` says it. No operation added, so nothing joins the pairs and sequences of `938`; the stop points join those of `952`.
