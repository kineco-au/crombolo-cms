# 1160 — A test run leaves no database behind

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want a test run on Postgres to delete every database it made, so that the server doesn't fill up with them.

## Context

Asked for by the maintainer, 2026-12-30. The local server held 1,395 databases that test runs had left, 28 GB.

**In the code** (`tests/support`, read; the names on the server agree):

- `isolate.ts` drops the one database of each process when it ends. `kept` in `operation-site.ts` makes a `<run>_start_<id>` for each site it keeps to copy, and drops the copies but never the start. Nearly all that were left are these.
- `<run>_beside` is made by hand in `change-transfer.test.ts` and `extension-versions.test.ts`, and a few of those were left too.
- `isolate.ts` drops what an earlier run left once it is six hours old, but only a name that ends with the run's id. One with anything after it is never dropped.

## Plan

1. In `isolate.ts`, the end of a process drops every database whose name begins with its own run's, not one alone. The sweep of what is six hours old takes names with anything after the id as well.
2. `scripts/test-parallel.ts` gives its shards one word to put in their names, and once all have ended drops what still has it, also when the run failed, was stopped with ctrl-C or a shard ran past its eight seconds. It says how many it couldn't drop.
3. The two tests that make a `_beside` by hand use `beside()` where they can.

Only names of the form `crombolo_test_<time>_<id>…` are ever dropped, so a site's own database on the same server is never touched. A run going on beside has another word, and is left alone.

**CI** makes a fresh server for each job: nothing changes there but the time the drops take, which is measured.

## Acceptance criteria

- [ ] A test shows a run leaving a database first, committed failing.
- [ ] After a whole run on Postgres, one that failed and one stopped with ctrl-C, no database of that run is on the server.
- [ ] What a killed run left is dropped by a later one once it is six hours old, whatever follows the id in its name.
- [ ] Two runs side by side don't drop each other's, and no database of another name is dropped.
- [ ] No product code, no `crombolo` command and no operation, so nothing joins the pairs and sequences of `938`, and no release note. `docs/testing.md` says it.
