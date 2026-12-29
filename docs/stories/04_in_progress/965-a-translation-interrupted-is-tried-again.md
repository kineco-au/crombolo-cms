# 965 — A translation interrupted is tried again

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want pages I sent for translation to come back even if the site restarted, so that they don’t wait for ever as sent.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A try is counted and its next time cleared before the service is asked (`claimTry` in `packages/data/src/repositories/translation-jobs.ts`, `attempt` in `packages/server/src/translation.ts`). A server stopped there leaves it *sent*, with no next try and no reason, until somebody
presses *Try now*. If the service had taken it and its answer wasn’t stored, it is sent and paid for twice.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A try cut off by a stop is made again by itself, within the limit of tries.
- [ ] Where the service may have taken it, that is said, and it isn’t sent again without asking, unless the service can be asked whether it has it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
