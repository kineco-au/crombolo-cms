# 951 — A benchmark that gets worse is noticed

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 945

## Story

As the maintainer, I want to be told when the large benchmark fails or a number gets much worse, so that it isn’t found by chance a week later.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The weekly benchmark of a large site (`.github/workflows/bench-large.yml`) failed on 2026-12-20 and
2026-12-27 and nobody saw it until 2026-12-28, with 0.115.0 and 0.116.0 released between. A rebuild’s peak memory rose by half in the same week, inside its
budget, so nothing failed. The numbers in `docs/performance.md` were measured on 2026-10-31. A release checks only its own CI run (`release:verify-ci`).

**To decide when it is planned:** how the maintainer is told: an issue opened in the repository, which anybody can read, or GitHub’s own notice.

## Acceptance criteria

- [ ] A failed weekly run tells the maintainer, the way decided, once for each failure and not again while it still fails.
- [ ] Each run’s numbers are kept, and a number a quarter worse than the middle of the last four runs fails the run, saying which and by how much.
- [ ] `release:verify-ci` refuses a tag where the last weekly run failed, unless the commit says `--skip-benchmark`, used only when the maintainer asks.
- [ ] `docs/performance.md` has the numbers of the latest run, written by the run.
- [ ] A test shows a worse number failing, and a noisy one within the quarter passing.
- [ ] No new `crombolo` command. The release skill, `AGENTS.md` and `docs/testing.md` say so.
