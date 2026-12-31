# 951 — A benchmark that gets worse is noticed

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 945

## Story

As the maintainer, I want to be told when the large benchmark fails or a number gets much worse, so that it isn’t found by chance a week later.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The weekly benchmark of a large site (`.github/workflows/bench-large.yml`) failed on 2026-12-20 and
2026-12-27 and nobody saw it until 2026-12-28, with 0.115.0 and 0.116.0 released between. A rebuild’s peak memory rose by half in the same week, inside its
budget, so nothing failed. The numbers in `docs/performance.md` were measured on 2026-10-31. A release checks only its own CI run (`release:verify-ci`).

**Decided** (2026-12-28): a failed run opens an issue in the repository, adds to it while the failure lasts, and closes it when a run passes. Anybody can read it,
which a benchmark’s failure may be.

## Plan

**Today.** `bench-large.yml` keeps its printed output as an artifact, `bench-large-<database>`. The numbers are printed by `afterAll` in `tests/load/large-site.bench.ts`. `scripts/sequences-issue.ts` (`1033`) already opens, adds to and closes an issue for the nightly run, and knows its own by title and author.

1. **The numbers as a file:** the benchmark writes its results as JSON where `CROMBOLO_BENCH_RESULTS` names one, kept beside the output for 90 days, the longest GitHub keeps one for a public repository, which is twelve runs.
2. **The comparison,** `scripts/bench-compare.ts`: takes the files of the last four runs that passed, for the same database, and fails a number a quarter worse than the middle of them, naming it and by how much. With fewer than four it says so and compares with what there is;
   with none the budgets alone hold. **Decided by the maintainer, 2026-12-30:** a number under a tenth of its budget isn't compared, as it moves too much from run to run to say anything. It is still printed and kept, still fails over its budget, and is compared from the run in which it passes the tenth. A run that failed so isn't among the next four, so a number that got worse goes on failing until it is mended, or until its new level is accepted by a line in `scripts/bench-accepted.json` with why.
3. **The issue:** what `sequences-issue.ts` has for GitHub and for finding its own is moved to `scripts/run-issue.ts`, used by both. One issue for both databases. A run cut off by its time is a failure; one cancelled by hand is not.
4. **`release:verify-ci`** (`ciProblem` in `scripts/release-verify-ci.ts`) reads the latest finished run of `bench-large.yml` on `main`, and refuses where it failed or where there is none in fourteen days, unless the commit says `--skip-benchmark`. *Run workflow* gives a new one.
5. **`docs/performance.md`:** `bun run release:bench-numbers` writes the latest run's numbers between two marks, as a step of preparing a release.

The workflow is given `actions: read` and, in the job that keeps the issue alone, `issues: write`.

**Tests, failing first:** `tests/bench-compare.test.ts` (a quarter worse, just within, fewer than four runs, a count), `tests/sequences-issue.test.ts` and `tests/release-verify-ci.test.ts`. No database is touched.

**What may break:** a release, on purpose. The large benchmark has to pass once before this is merged; `945` leaves that open.

**Order:** needs nothing of `1114` to `1125`. Best early, so that four runs are there before 0.118.0 rewrites what they measure. **Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Size S.

**Seen while `1215` was built:** the undo of a very large order costs about 6 ms an item on Postgres: at 50,000 items, 42 s on SQLite and 301 s on Postgres (`1215`'s doc has the table). It is to be weighed here.

## Acceptance criteria

- [ ] A number under a tenth of its budget opens no issue however much worse it is, and one over the tenth and a quarter worse does.
- [ ] A failed weekly run tells the maintainer, the way decided, once for each failure and not again while it still fails.
- [ ] Each run’s numbers are kept, and a number a quarter worse than the middle of the last four runs fails the run, saying which and by how much.
- [ ] `release:verify-ci` refuses a tag where the last weekly run failed, unless the commit says `--skip-benchmark`, used only when the maintainer asks.
- [ ] `docs/performance.md` has the numbers of the latest weekly run, copied in as a release is prepared.
- [ ] A test shows a worse number failing, and a noisy one within the quarter passing.
- [ ] No new `crombolo` command. The release skill, `AGENTS.md` and `docs/testing.md` say so.
