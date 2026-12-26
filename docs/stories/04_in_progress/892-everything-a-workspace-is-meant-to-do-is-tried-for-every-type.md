# 892 — Everything a workspace is meant to do is tried, for every type

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.116.0
**Depends on:** 375

## Story

As someone working in a workspace, I want everything it offers to work on what I made there as well as on what was there before, so that I don't
find out half way through that something can't be moved, deleted or published.

## Context

Asked for by the maintainer, 2026-12-26, after `891`: a picture added in a workspace could not be moved or deleted there, and no test had tried. One list,
`WORKSPACE_OPERATIONS`, names what a workspace supports. A test holds the operations on types to being on a list; none holds every operation to
working, and the tests there are mostly act on Main's items.

**Decided** (2026-12-26): the tests are written first, and then what fails is fixed, in this release.

## Acceptance criteria

- [ ] Every operation on the list is tried on an item made in the workspace, on one of Main's it hasn't touched and on one of Main's it has changed,
      for every type that has it.
- [ ] Each is judged by what it did: read back in the workspace, Main and another workspace unchanged, and Main the same as the workspace once
      published.
- [ ] The tests are committed failing, before any fix, and each failure is then fixed, or is a limit decided before that is refused with its reason.
- [ ] An operation added to the list without being tried fails the suite.
- [ ] The same is tried with the command line's `--workspace`.
- [ ] No new command. The docs say what changed, with tests on SQLite and Postgres and release notes.
