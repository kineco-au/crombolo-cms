# 965 — A translation interrupted is tried again

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want pages I sent for translation to come back even if the site restarted, so that they don’t wait for ever as sent.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

A try is counted and its next time cleared before the service is asked (`claimTry` in `packages/data/src/repositories/translation-jobs.ts`, `attempt` in `packages/server/src/translation.ts`). A server stopped there leaves it *sent*, with no next try and no reason, until somebody
presses *Try now*. If the service had taken it and its answer wasn’t stored, it is sent and paid for twice.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A try cut off by a stop is made again by itself, within the limit of tries.
- [x] Where the service may have taken it, that is said, and it isn’t sent again without asking, unless the service can be asked whether it has it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/translation-interrupted.test.ts`): each fault, as read. Two more came with it: a stop while what came back was put in place left the job in review with some of its pages, and in nobody's Inbox; and a fault there, with no stop, asked the service again for what it had already answered.

**A try is noted while it is under way** (`TranslationTry` in `repositories/translation-jobs.ts`, in `key_value` under `Crombolo.TranslationTry:<job>`, so no migration): which background job makes it, how many in a row were cut off, whether the service was asked, what it answered and the workspace opened. The note is written and
taken away in the transaction that records what the note is of.

**The background job runs again** after a stop, as any does, and finds its own name on the note (`cutOff` in `translation.ts`). It queues another try; or says the service may have it; or puts the rest of what came back in the workspace begun, passing over what is there. Five in a row stop it. It was queued to run once
only, which `964` would have failed it for.

**No service can be asked whether it has a job:** neither connector offers it, and `collect` needs the id that `submit` answers. So the third criterion is met by asking the person. A connector could be given such a call later.
