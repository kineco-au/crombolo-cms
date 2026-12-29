# 1083 — An open workspace is taken whole

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody who sends a workspace to another site before publishing it, I want all of it to arrive, so that both sites end the same.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **A page made or copied in it** arrives as a draft though the publish makes it live (`793`). A note says so.
- **A Library folder made in it** isn't in the change, unsaid, and its items land at the top.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A page made in an open workspace is live on the other site once published there, as a new page of a workspace is here.
- [ ] Library folders go with it, made, renamed, moved and binned.
- [ ] Taken while open and taken once published, the same workspace arrives the same.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
