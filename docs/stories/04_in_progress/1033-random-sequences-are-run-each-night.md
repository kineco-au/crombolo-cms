# 1033 — Random sequences are run each night

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As the maintainer, I want the random sequences run for longer than a release build allows, so that rare faults are found before a release and not by it.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. 

A release build runs them for ten minutes on each database. Asked of the plan for 0.117.0: an hour each night would find more.

**Decided by the maintainer, 2026-12-29:** an hour on each database, every night `main` has changed. GitHub's standard machines are free for a public repository; paid for, it would be about 60 hours a month.

**Decided by the maintainer, 2026-12-30:** the random tests are a scheduled pipeline and not in CI, for 0.117.0. So the job on a release commit goes, with `--skip-sequences`, and a release is not refused for want of it. The random stops of `952` were in the same job and go with it. The pairs of operations and the kept sequences are not random, and stay in CI.

**What is public:** the issue and the run's log give the seed and not the steps, since a failure may be a fault that loses content and isn't fixed yet. The seed does the same steps again on a developer's own machine.

## Acceptance criteria

- [x] A scheduled workflow runs the sequences on SQLite and Postgres, from a new seed each night, for an hour on each.
- [x] A failure opens an issue in the repository with the seed and the commit, adds to it while it lasts and closes it when a night passes, as `951` does for the benchmark.
- [x] It runs only when `main` has changed since the last night it passed.
- [x] Neither the issue nor the log says what the steps were.
- [x] The random stops of `952` run in it too, for ten minutes on each database.
- [x] CI no longer runs either on a release commit, `release:verify-ci` doesn't ask for them, and `--skip-sequences` is gone from the workflows and the docs.
- [x] `docs/testing.md` says how to run a night’s seed again.
- [x] No `crombolo` command: it adds a workflow only.
- [ ] It has run once in GitHub Actions, started by hand, with what it does to the issue looked at. It can't before `main` is pushed.

## Implementation

- **The workflow** is `.github/workflows/sequences.yml`, at 01:30 UTC. `scripts/sequences-issue.ts` says beforehand whether there is anything to run, and keeps the issue afterwards.
- **An issue's seeds are run again first,** each night. A night of new seeds that finds nothing doesn't show that an old fault is gone, so the issue is closed only by a night in which those pass too.
- **Only an issue these runs opened is theirs:** one of the same title by somebody else is left alone, and nothing but seeds is read from its text.
- **`CROMBOLO_SEQUENCES=seeds`** (`tests/support/seeds-found.ts`) keeps the steps out of the log. Tried on 2026-12-30 with three seeds known to fail: the log and the file of what was found have the seed alone.
- **Tests:** `tests/sequences-issue.test.ts`, and `tests/test-shard.test.ts` holds CI to having neither run.

**What is left, 2026-12-30.** One run in GitHub Actions, which needs `main` pushed. Then *Run workflow* on `sequences.yml`, and a look at the issue it opens or closes. A new seed is likely to find something (`938`, “What is left”), so the first runs should open one.
