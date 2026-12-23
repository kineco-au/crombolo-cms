# 647 — Bun workers soak tested for running actions

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** S · **Release:** after 1.0
**Depends on:** —

## Story

As the maintainer, I want to know that a Bun worker frees what it held when it is stopped, and stops
cleanly with work in progress, so that running server actions in workers rests on something measured
rather than hoped.

## Context

From the proposal [`actions-in-workers.md`](../../proposals/actions-in-workers.md), accepted
2026-12-18 for after 1.0. Bun's `Worker` is marked experimental. Stories `648` and `649` rely on
stopping a worker to unload old action code; if stopping one leaks, or leaves a post half done, the
design gives back the problem it was meant to fix. This is the test that says so first, written
apart from the CMS so it can be rerun on each Bun release.

## Acceptance criteria

- [ ] A script swaps a worker a thousand times under a steady load of calls, each worker holding a
      timer, an open socket and a few megabytes, and reports the process's memory after each hundred.
- [ ] It stops a worker with calls in progress and reports what each caller received.
- [ ] It runs on the Bun the CMS pins, on demand (not in the unit suite), and its result for that
      Bun is recorded in `docs/testing.md`.
- [ ] A finding that stopping a worker does not free it, or leaves a call unanswered, is written up
      in the proposal and stops `648` until a Bun release fixes it.
