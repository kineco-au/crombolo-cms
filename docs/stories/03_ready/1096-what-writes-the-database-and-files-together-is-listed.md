# 1096 — What writes the database and files together is listed

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 952, 1064

## Story

As a developer, I want every piece of work that writes the database and files set side by side, so that one journal is built for all of them and none is missed.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. The database's part of a piece of work is whole or not there, and its files are neither. Eight pieces of work each keep a note of what is left to do outside the database, each built in a story of its own (`788`, `952`, `960`, `961`, `963`, `1000`, `1064`), and two keep none that outlasts the server (`1005` and `1008`, `1000`). The proposal has them in a table, from the stories and not from the code read side by side.

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`).

Not to be started before 0.117.0 is out.

## Acceptance criteria

- [ ] A table in `docs/` says of each piece of work that writes both: where its note is and what it holds, its steps and whether each bears being done twice, who finishes it and when, the lock it is finished under, what a server does that hasn't its files, and what `crombolo health` says of it.
- [ ] Work that writes both and keeps no note, or one in memory alone, is listed with it. Each that isn't in `1097` to `1099` is added to one of them, or is a story of its own.
- [ ] `1097`, `1098` and `1099` are given their sizes from the table, and their criteria are corrected to it.
- [ ] Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc.
