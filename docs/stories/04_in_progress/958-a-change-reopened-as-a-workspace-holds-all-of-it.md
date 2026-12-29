# 958 — A change reopened as a workspace holds all of it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who undoes a change to carry on with it, I want the workspace to hold everything the change did, so that publishing it again gives me what I had.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`crombolo revert --to-workspace` (`reopen` in `packages/server/src/changes-api.ts`) writes files and pages alone. Library and media items, deletions, moves, orders and access rules are left out, unsaid. Pages the change made are in
the recycle bin by then, so the workspace edits a binned page. It runs after the undo has committed and in no transaction, so a failure leaves the undo done, half a workspace, and an error for an answer.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The workspace holds everything the change did: pages, media, Library items, dictionary words, deletions, moves, orders and who may see what.
- [ ] Published, it leaves Main as the change had. What can’t be held is named in the answer.
- [ ] The undo and the workspace are made together or not at all.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
