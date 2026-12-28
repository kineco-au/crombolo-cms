# 974 — Purging types leaves what a workspace still uses

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone working in a workspace, I want a field I still have to keep its text, so that a clean-up in Main doesn’t empty it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`crombolo types purge` deletes each field Main has removed, with every value (`purgeRetired` in `packages/data/src/repositories/content-types.ts`). A workspace whose own copy of the type still has the field reads and writes those same rows. Whole types and data types are kept when a workspace uses them; fields
weren’t thought of.

Turning off *varies by environment* in Main also deletes workspaces’ values for environments.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Purge keeps a field an open workspace still has, and names it with the workspace.
- [ ] It goes at the next purge after that workspace is closed.
- [ ] A setting changed on Main’s type deletes no value of a workspace’s.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
