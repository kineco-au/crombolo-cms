# 1033 — Random sequences are run each night

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S
**Depends on:** 938

## Story

As the maintainer, I want the random sequences run for longer than a release build allows, so that rare faults are found before a release and not by it.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

A release build runs them for ten minutes on each database. Asked of the plan for 0.117.0: an hour each night would find more.

**For the maintainer to decide when it is planned:** how long and how often, against what the pipeline costs. An hour a night on both databases is about 60 hours a month.

## Acceptance criteria

- [ ] A scheduled workflow runs the sequences on SQLite and Postgres, from a new seed each night, for the time decided.
- [ ] A failure opens an issue in the repository with the seed and the fewest steps, adds to it while it lasts and closes it when a night passes, as `951` does for the benchmark.
- [ ] It runs only when `main` has changed since the last night it passed.
- [ ] `docs/testing.md` says how to run a night’s seed again.
- [ ] No `crombolo` command: it adds a workflow only.
