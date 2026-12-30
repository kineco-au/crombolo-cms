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

- [ ] A scheduled workflow runs the sequences on SQLite and Postgres, from a new seed each night, for an hour on each.
- [ ] A failure opens an issue in the repository with the seed and the commit, adds to it while it lasts and closes it when a night passes, as `951` does for the benchmark.
- [ ] It runs only when `main` has changed since the last night it passed.
- [ ] Neither the issue nor the log says what the steps were.
- [ ] The random stops of `952` run in it too, for ten minutes on each database.
- [ ] CI no longer runs either on a release commit, `release:verify-ci` doesn't ask for them, and `--skip-sequences` is gone from the workflows and the docs.
- [ ] `docs/testing.md` says how to run a night’s seed again.
- [ ] No `crombolo` command: it adds a workflow only.
