# 1174 — A time belongs to a release alone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1122

## Story

As a maintainer, I want one clock for everything that is published at a time, so that a fault in scheduling is mended once.

## Context

Item 3 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A workspace and a release each have a clock, a claim, a check and a retry: eleven pairs of functions over the same dozen columns. Faults from the two differing: `817`, `962`, `969`, `971`, `1027`.

A workspace given a time becomes a release of one, kept out of the list of releases. People notice nothing. After `1116` and `1117`, which are done, and `1122`.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. **The pairs,** side by side, with where they differ: a table in this doc. Each difference is meant or an accident.
2. A migration makes each workspace with a time a release of one, marked as such. *Releases* and `crombolo release list` leave it out; *Scheduled* and the workspace's *Scheduling* show it as today.
3. The workspace's clock, claim, check and retry go. The time to unpublish (`1117`) and a change with no workspace (`1148`) ride on the release's.
4. Tried beside a server on the release before, which still reads the workspace's columns: they are kept and written until the release after.

## Acceptance criteria

- [ ] A workspace with a time is published by the release's clock, and the workspace's own is gone: a test fails where anything else claims a time.
- [ ] *Scheduling*, *Scheduled*, the inbox and `crombolo workspace schedule` show and do what they did; their tests pass unchanged.
- [ ] A site upgraded with times waiting publishes each at its time, on SQLite and Postgres, and beside a server on the release before.
- [ ] Each accident in the table is gone, with a test.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] No new command. Scheduling is in the pairs and sequences already; a workspace's time and a release's are tried by the same cases now.
- [ ] Release notes, with what people would notice.
