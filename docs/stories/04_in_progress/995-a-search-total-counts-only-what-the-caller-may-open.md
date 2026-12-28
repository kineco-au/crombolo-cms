# 995 — A search total counts only what the caller may open

**Epic:** I — Hardening · **Priority:** could · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who keeps a type of page out of the API, I want its pages not to be counted either, so that a total doesn’t tell of them.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** A search through the delivery API leaves out pages of types it is set not to serve, and counts them in `total` and `counts` (`contentSearch` in `packages/api-delivery/src/handler.ts`). `docs/delivery-api.md` says that the total counts only what the caller may open. Paging also comes up short.

**Found while `991` was built, 2026-12-29,** by reading: copying or moving a change to another workspace names what comes with it (`comes` in `packages/server/src/workspaces.ts`, `along` in `workspace-copy.ts`), in the check, the answer, the refusal and the log, without asking whether the person may open it.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Totals, counts and pages agree with the items a caller can page through, for one with a key, a member and nobody signed in.
- [ ] What comes with a change copied to another workspace is named only to somebody who may open it, and counted otherwise.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
