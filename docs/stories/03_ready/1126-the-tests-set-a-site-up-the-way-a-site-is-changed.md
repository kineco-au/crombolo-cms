# 1126 — The tests set a site up the way a site is changed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every test to put its pages, media and types into Main the way a site does, so that closing Main to direct changes doesn't break a thousand tests that weren't about that.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), found in planning on 2026-12-30 and built first, before `1119` closes Main. About 343 of the 1,076 test files make or publish a page straight in Main through the Management API as their set-up, and 39 already run with `mainWorkspaceOnly` set.

A test's set-up isn't what it tests. One helper makes what a test needs in Main, through a workspace that is published, or through the repositories where a test is below the API. The tests that are about a direct change to Main are another matter: each is rewritten for a workspace or goes, in `1119`, `1123` and `1124`.

## Acceptance criteria

- [ ] The story counts first, from the code: the test files that write to Main as set-up, by how they do it, and those that are about the write itself. The count is in this doc.
- [ ] One helper in `tests/support/` puts pages, media, Library items and types into Main, live or down, in the languages asked for, and every set-up that wrote to Main directly uses it. It costs a test no more than a tenth more time, measured on the ten slowest files that use it.
- [ ] With `mainWorkspaceOnly` set for the whole suite, what still fails is only what is about a direct change to Main, and each such file is listed here with the story that takes it: `1119`, `1123` or `1124`.
- [ ] Nothing in `packages/` changes in this story, and the suite passes as it is, on SQLite and Postgres, with the setting off.
- [ ] `docs/testing.md` says how a test sets a site up, and a guard test fails for a new test that writes to Main as set-up another way.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it changes tests alone.
