# 1001 — A server that is behind says so and catches up

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who runs a site on several servers, I want none of them to publish from old files or serve old pages, so that a restore or a deploy leaves them all alike.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **After a restore** a server left running serves the pages from before it, until the database’s count passes the one it had or it is restarted (`#catchUp` in `packages/server/src/schema.ts`). `crombolo restore` refuses only while `crombolo start` runs from the same folder. `docs/operations.md` says that others are to be stopped by hand, and nothing names them, though the
  database lists the servers in use.
- **Publishing types from old files** (not settled by reading): whether a server is behind is asked before it waits for the schema lock, and not under it. One with its own disk could publish over types another has just published, and retire what that added.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A database put back under running servers, by `crombolo restore` or by the host’s own tools, has each of them serving what it holds within a minute.
- [ ] `crombolo restore` names the servers still running and asks before it goes on, with an option for scripts.
- [ ] A test with two servers, each with its own disk, publishes types from both at once: neither loses what the other added.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
