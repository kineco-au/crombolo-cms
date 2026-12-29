# 986 — A change sent to another site brings all of it

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who sends a change to another site, I want everything in it to arrive or be named, so that nothing is lost on the way.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A page taken out of the bin and edited in one change arrives with its old text, unsaid (`stagePage` in `packages/server/src/change-transfer.ts` returns once it has restored it). A send-back that joins the two loses it the same way.
- What is asked for *since* a change carries no deletions or moves and doesn’t say so (`exportSince`). A page made and then binned since arrives as a draft at the top level.
- A page restored from Main’s bin in an open workspace is left out of that workspace’s export, unsaid.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A page restored and edited arrives restored and edited.
- [ ] Deletions, moves and restores since a change are carried.
- [ ] What can’t be carried is named where the change is made and where it arrives.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
