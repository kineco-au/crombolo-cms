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

1. **The numbers of each run** are kept with it, as its output is today. The next run reads the last four that passed.
2. **The comparison,** a script with a test: a quarter worse than the middle of those four fails, naming the number.
3. **The issue,** opened, added to and closed by the workflow, with the one permission that needs.
4. **`release:verify-ci`** looks at the last weekly run. The release step copies its numbers into `docs/performance.md`: the run itself pushes nothing to
   `main`, as every push there starts CI.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out.

## Acceptance criteria

- [ ] A failed weekly run tells the maintainer, the way decided, once for each failure and not again while it still fails.
- [ ] Each run’s numbers are kept, and a number a quarter worse than the middle of the last four runs fails the run, saying which and by how much.
- [ ] `release:verify-ci` refuses a tag where the last weekly run failed, unless the commit says `--skip-benchmark`, used only when the maintainer asks.
- [ ] `docs/performance.md` has the numbers of the latest weekly run, copied in as a release is prepared.
- [ ] A test shows a worse number failing, and a noisy one within the quarter passing.
- [ ] No new `crombolo` command. The release skill, `AGENTS.md` and `docs/testing.md` say so.
