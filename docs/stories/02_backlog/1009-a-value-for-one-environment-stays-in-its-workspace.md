# 1009 — A value for one environment stays in its workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 989

## Story

As an editor working in a workspace, I want a field’s value for one environment to be saved there, so that Main isn’t changed before the workspace is published.

## Context

Found while `974` was built, 2026-12-29, by reading. Not yet covered by a test.

The values a field has for each environment are read and written at `environment-values` (`packages/server/src/environment-values-api.ts`), which doesn’t look at the workspace the person has open. One set there is saved to Main, the others are shown as Main has them, and only Main’s type is asked whether the field varies by environment. `989` changes who may use the same routes, so this follows it.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Read and set with a workspace open, each value is the workspace’s own, and Main is as it was until the workspace is published.
- [ ] The type asked is the workspace’s where it has its own copy.
- [ ] A workspace the person may not use is refused as everywhere else.
- [ ] Such a value is in what the workspace says it changes, is published and undone with it, and clashes with one Main has been given since as any other field does.
- [ ] No other route of the back office that reads or writes a page ignores the workspace: a test goes through them, so a new one is covered or fails it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
