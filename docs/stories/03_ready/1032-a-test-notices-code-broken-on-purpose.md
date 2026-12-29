# 1032 — A test notices code broken on purpose

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the maintainer, I want to know which code no test would miss, so that tests are written where a break would go unseen.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

Suggestion 13 of the plan for 0.117.0. `948` stopped tests passing by doing nothing; this asks whether they would fail when the code is wrong.

## Acceptance criteria

- [ ] A script breaks the code of undo, publishing and imports one small change at a time (a check taken out, a condition turned round, a write left out) and runs the tests that the change is likeliest to break.
- [ ] It reports each break no test noticed, by file and line. It runs when asked, not on every push.
- [ ] The breaks nobody noticed in its first run are each given a test, or listed with why none is needed.
- [ ] `docs/testing.md` says how to run it on other code.
- [ ] No `crombolo` command: it is a script of the repository.
