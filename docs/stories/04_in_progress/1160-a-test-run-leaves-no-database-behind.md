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

- [x] A test shows a run leaving a database first, committed failing.
- [x] After a whole run on Postgres, one that failed and one stopped with ctrl-C, no database of that run is on the server.
- [x] What a killed run left is dropped by a later one once it is six hours old, whatever follows the id in its name.
- [x] Two runs side by side don't drop each other's, and no database of another name is dropped.
- [x] No product code, no `crombolo` command and no operation, so nothing joins the pairs and sequences of `938`, and no release note. `docs/testing.md` says it.

## Implementation

**The test first.** `tests/run-databases.test.ts` runs the test runner on two files that each make a database beside their run's, and looks at the server. It failed all four ways: a run that ended and one whose tests failed left each process's `_start`, and one with its processes killed or stopped with ctrl-C left its own databases too.

**What was built**

- `tests/support/run-databases.ts` holds the names and the dropping, for `isolate.ts` and `scripts/test-parallel.ts` alike. Only `crombolo_test_<time>_<id>`, alone or followed by `_…`, is ever dropped, which is proven on names as strings, on both databases.
- `isolate.ts` drops every database of its own process as it ends, within the eight seconds it had. The sweep takes what is six hours old whatever follows the id, and still leaves one somebody is in. A run's database is now always called `crombolo_test_…`, whatever the configured one is called, and a sweep no longer drops one of another name.
- `scripts/test-parallel.ts` names its processes `<time>_<id>_<n>`. Once all have ended, or on ctrl-C, `docker stop` or a closed terminal, when it kills them first, it drops what still has the word, for a minute at most, and says how many it couldn't. That changes no exit code; a run that is stopped exits 130, 143 or 129. A word of its own after the id would have made the longest names too long for Postgres's 63 letters, so the id is the word.
- `change-transfer` and `extension-versions` make their second site with `beside()`. `operation-site.ts` and `beside.ts` needed no change: what they make begins with their run's name.

**Seen on the server**, 2026-12-31, in the containers: nothing left of a run of three files that keep a site to copy, of that run stopped with ctrl-C at a terminal (six databases while it ran, 0.3 s to end), with `docker stop` (0.2 s), and of a longer one interrupted after 22 minutes (2 s).

**The time the drops take**: 7 ms with nothing left, 21 ms for one database, 0.14 s for four and 0.7 s for twelve, on a server other runs were using. A CI job's `--shard` run goes the same way.

**Not covered**: `bun run test:sequences` and `test:stops` start their own processes, not through `test-parallel.ts`. Each drops its own as it ends; one stopped half way leaves them to the sweep. So does a runner killed outright. The sweep would take a `_start` nobody is in from a run still going after six hours.
