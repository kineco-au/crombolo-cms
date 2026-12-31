# 1173 — Publishing is one act, however it was asked for

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1138, 1193

## Story

As a maintainer, I want one `publish` that every way of publishing goes through, so that a check added for one way holds for all of them.

## Context

Item 2 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). One engine writes, but nine ways lead to it: by hand, by the last approval, past approval, several together, a release, a time, and more. Each has its own checks and its own record of who approved. Faults from the ways differing: `705`, `967`, `971`, `1000`, `1027`.

Two faults read on the way, each to be shown by a failing test first: a release drops who approved a change brought from another site, where publishing by hand keeps it; and a publish without approval is recorded after it commits, so a server stopped between leaves it published with no record that approval was passed over.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. **List the ways** and, for each, what it checks, in what order, and what it records: a table in this doc.
2. One `publish(what, how)`: the checks in one order, then the write, with the approvals and the end of the request written in the publish's own transaction.
3. Several published together is a release without a name, so that path goes.
4. Each way becomes a caller that says only how it was asked for. A refusal has the same words whichever way asked, unless the table says the difference is meant.
5. A test over the source: nothing but `publish` calls the engine.

## Acceptance criteria

- [ ] Every way of publishing goes through one function, and a test fails where another calls the engine.
- [ ] Who approved, and that approval was passed over, are written in the publish's transaction: a server stopped at any point leaves both or neither, tried by the random stops.
- [ ] A change brought from another site keeps who approved it when it is published in a release.
- [ ] Each refusal is worded one way, and the ones that changed are in the release notes.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] The commands that publish (`crombolo workspace publish`, `release publish`, `changes apply`) answer as before: their tests pass unchanged.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, with what people would notice.
