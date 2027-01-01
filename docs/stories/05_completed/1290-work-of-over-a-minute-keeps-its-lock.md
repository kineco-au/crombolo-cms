# 1290 — Work of over a minute keeps its lock

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who hosts Crombolo on Postgres, I want a publish, an import or an upgrade that takes minutes to keep its lock until it is done, so that nothing else is written meanwhile, and so that what I am told of it is true.

## Context

On Postgres the first lock a piece of work takes is held by a transaction of its own (`PostgresLockManager`, `packages/data/src/locks.ts`). The work under it runs in another transaction, on another connection, so the lock's says nothing for as long as the work takes. Story 559 has Postgres close any transaction that says nothing for 60 seconds. So work of over a minute lost its lock midway, went on, and committed.

Seen on `v0.117.1`, on Postgres, with the work held for 75 seconds and a second server on the same database:

| | What the first was told | What the second got | What was left |
| --- | --- | --- | --- |
| A publish; the second publishes another workspace that changed the same page | an error after 60 s | published at 76 s, with no conflict said | the second's text, and both changes in the list |
| A publish; the second publishes the same workspace | an error after 60 s | published at 76 s | the page right, published twice |
| A whole replace; an editor saves a page | an error, though its content went in | the save was taken at 60 s | the import's text |
| The first two again, held for 5 s | published at 5 s | refused after 5 s, with the conflicts, or as published already | right |

The conflict check is made once the publish has its lock, so keeping the lock is what mends it. SQLite's locks are in-process and don't have this. The limit came with 559, in 0.100.0.

## Plan

1. **The lock's transaction says something every 15 seconds** while work runs under it. The 60 seconds stay, so a lock whose machine or network is gone is freed as before. Lifting the limit instead was weighed: such a lock would then wait for Postgres's TCP keepalive, two hours where nobody set it.
2. **The lock is asked for just before each commit.** A server that stood still for over a minute has lost it all the same, and so has one whose connection broke. The transaction is then rolled back, and the work answers what work cut off at its two minutes does: "This took too long, so nothing was changed. Try again in a moment."
3. **Once it is known to be lost**, the work is cut off: it takes no more locks and begins no more transactions.
4. **What committed is never told as failed** because its lock's connection closed after. The end of the work is what the work itself answers.
5. **Work that puts files in place, or takes them away, asks just before**, as no commit does it for it: `finishWork` before each step, an import's files and those of its undo, definitions sent from another site, and media.
6. **An import whose content is in finishes itself.** It may run in a folder that nobody else has, as in a container of its own. On `v0.117.1` it took itself for failed at 60 seconds, deleted its staged files and the media it had placed, and then its content committed: no server could finish it.
7. **A lock held for ten minutes is told of once in the log**, with what holds it.

Not closed here: an import whose lock is lost once its content is in is finished later by moving whole folders, so a file saved or published in between is replaced then. Story 1284 closes that.

## Acceptance criteria

- [x] On Postgres, work of longer than the limit keeps its lock, and another server waits for it. *`locks-lost`, and work of 75 seconds: another server had the lock after 74 s.*
- [x] Work whose lock was lost before its commit writes nothing, and says so. *`locks-lost`, `locks-lost-files`.*
- [x] A server that stood still for longer than the limit writes nothing when it goes on. *`locks-lost`.*
- [x] Work that committed is never reported as failed because its lock's connection closed. *`locks-lost`.*
- [x] Two publishes of the same page, the first slow: the second is refused with the conflict. *`locks-lost-files`; after 75 s: 200, and 409 for the second.*
- [x] An import whose lock is lost between its commit and its files takes it again, puts them in and is a success. *`locks-lost-files`.*
- [x] Where it can't, it puts none in place, says that its content is in and how it is finished, and keeps its staged files and its media. A server with its folder finishes it. *`locks-lost-files`.*
- [x] A media file isn't put live by work whose lock is lost. *`locks-lost-files`.*
- [x] A lock held for over ten minutes is in the log once, with what holds it. *`locks-lost`.*
- [x] The cases above are tried again on this branch and are right: an import of over a minute with nobody else writing and with an editor saving, a publish, and a migration step with a second server starting. *on Postgres, each import of 75 s ended as done with its template and image in and nothing in `crombolo health`. An editor's save waited and was kept, a publish was answered 200 after 75 s, and each migration step ran once.*
- [x] `docs/architecture.md` says what is held, what another server sees meanwhile and what frees it, and which work isn't covered. *“Bounded holds and waits”.*

No command: nothing is added that a person asks for. The pairs of operations have none to add either, as it is each operation that takes long.
