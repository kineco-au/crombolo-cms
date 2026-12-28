# 948 — Tests can’t pass by doing nothing

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who relies on Crombolo’s tests, I want a test to fail when what it asked for was refused, so that a green run means the thing was done.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The large benchmark passed for weeks while every publish in its last two steps was refused: it
never looked at the answers (`945`). On 2026-12-28, 329 calls in 101 of the 945 test files send a change with `put`, `post` or `del` and do nothing with the answer.
Most are set-up for what the test is about, and a refusal there shows only as a confusing failure later, or not at all.

## Plan

1. **The helper refuses silence.** `put`, `post` and `del` in `tests/support/harness.ts` note whether the test read each answer: its status, its body or its
   headers. After each test, from the preload every run has (`tests/support/isolate.ts`), a refusal nobody read fails it, naming the call.
2. **A server error fails the test it happened in,** asked for or not, with what was logged. The few tests about server errors say so.
3. **The sweep:** the suite run with both, and each test that now fails looked at. One that was passing while doing nothing is a finding, fixed in 0.117.0.
4. **The load tests and benchmarks** the same. A test holds new test files to it.

## Acceptance criteria

- [ ] A change a test sends and doesn’t look at fails the test when it is refused. A test shows that, on a refusal put there on purpose.
- [ ] A server error in any test fails it, with the error. Tests about them are on a list, with why.
- [ ] Every test that was passing while its steps were refused is listed here, with what it then showed.
- [ ] The load tests and benchmarks check their answers too.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says how a test expects a refusal.
