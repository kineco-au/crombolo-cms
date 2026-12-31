# 1178 — What only Main keeps in files is saved by one function

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097, 946

## Story

As a maintainer, I want one function to save a file that only Main keeps, so that none of its writers leaves a step out.

## Context

Item 7 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Member types, workflows, languages, addresses and an extension's types are kept in files that only Main has. Eleven writers each do some of: lock, check what is scheduled, write, raise the version, record who, tell other servers, put back on failure. Nearly each leaves out another. Faults: `999`, `1005`, `1008`, `1046`, `1066`, `1069`.

`1097` finishes work cut short; it doesn't make the writers share the rest. `946` moves languages to the site's settings, so this follows it.

People would notice more in *Changes*, each with a name.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. The eleven writers against the seven steps: a table here, with a test for each step a writer leaves out.
2. `saveMainFile(what, change, by)` does all seven, through `1097`'s journal.
3. Each writer becomes a caller. What shows in *Changes* gets a name that says what was changed.
4. A test over the source: nothing else writes those folders.

## Acceptance criteria

- [ ] Every writer of a file only Main keeps goes through one function, and a test fails where another writes there.
- [ ] Each does all seven steps: for each, a test that a second server sees it, that a failure puts it back, and that *Changes* names it and who.
- [ ] The random stops find no half-written file.
- [ ] Their commands (`crombolo languages`, `workflows`, `member-types`, `routes`) answer as before.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, with what people would notice.
