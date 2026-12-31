# 1185 — Putting an item into a workspace, and taking it out, are written once

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088, 1195

## Story

As a maintainer, I want one piece of code to put an item into a workspace and one to take it out, so that copy, a pick, staging again and reopening can't leave it half there.

## Context

Item 14 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Copy, a pick in a release, staging again and reopening each write an item's state into a workspace by hand. Faults: `926`, `958`, `970`, `1021`, `1039`, `1056`, `1072`.

`1159`, which is done, wrote the first part: what else goes with a waiting row. This follows `1088`, which gives a workspace one module for an item's place.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. What an item's state in a workspace is made of, table by table, and which of the four writers sets each: a table here, with a test for each one left out.
2. `putIn(workspace, item, state)` and `takeOut(workspace, item)` in `1088`'s module.
3. The four call them. A test over the source: nothing else writes those rows.

## Acceptance criteria

- [ ] Copy, a pick in a release, staging again and reopening put an item in and take it out through two functions, and a test fails where another writes those rows.
- [ ] After each, the workspace holds the same for the item as if it had been changed there by hand: one table of cases, on both databases.
- [ ] The faults listed above each have a case.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
