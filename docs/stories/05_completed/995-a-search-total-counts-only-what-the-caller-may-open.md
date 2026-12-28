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

- [x] A test shows each fault first, committed failing.
- [x] Totals, counts and pages agree with the items a caller can page through, for one with a key, a member and nobody signed in.
- [x] What comes with a change copied to another workspace is named only to somebody who may open it, and counted otherwise.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first.** `tests/search-totals.test.ts` pages through a search with a key, as a member and as nobody, with a type kept out by either list. The total was that of every match, and the pages came up short. `count=type` named the type kept out.
  `tests/workspace-copy.test.ts` copies a page whose parent comes along, as somebody who may not open the parent: its name was in the check, the question, the answer, the refusal and both workspaces' history.
- **Types.** The types a search asks for are now narrowed to those the API serves before it is made (`searchedTypes` in `packages/api-delivery/src/handler.ts`), so any search provider counts and pages right. A search for only types it doesn't serve answers none.
- **Found while building it:** a page published below one that isn't is in the index, and no visit reaches it. It was counted and not shown, in the delivery API and in the site's own search. The published cache knows
  which unpublished pages have published ones below them, in each language, and a search is told those are closed (`PublishedCache.reachable`). Both searches use it.
- **What comes with a copy** is named where the person may open it in the workspace it is copied from, and counted otherwise, as `comesUnnamed`. Files are named as before: whoever copies must be able to change them. The dialog and `crombolo workspace copy` say the count.
  With *Move*, one that stays behind and may not be opened is "An item you may not open".
- **No migration and no new command.** `docs/delivery-api.md`, "Search"; `docs/workspaces.md`, "Copying a change to another workspace".
