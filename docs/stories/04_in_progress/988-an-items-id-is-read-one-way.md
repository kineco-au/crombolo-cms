# 988 — An item’s id is read one way

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who limits people to part of a site, I want that limit to hold however an id is written, so that nobody reads or changes what is outside it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, high.** Postgres only. The lookup that says where an item sits is asked for the id as it was sent and answers by the id as it is stored (`createNodeLookup` in `packages/server/src/access.ts`, `placesOf` and `within` in `packages/api-management/src/authorization.ts`). Written without dashes or in braces, it finds nothing, which is taken for *missing, the
handler will say so*. The handler’s query then finds the row, as Postgres reads all those forms. A signed-in person limited by a start folder or by a page’s permissions reads drafts of pages, media, Library items and blueprints outside it, and changes or deletes blueprints. Writes to the others ask again by the place found, and hold. SQLite compares text and isn’t affected.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] An id in any other form is refused, or read as the same id by everything that sees it, before anybody’s rights are asked.
- [x] A test on Postgres sends each form to every route that takes an id, as somebody who may not see the item.
- [x] An item whose place can’t be found is refused to anyone who isn’t given the whole tree, not passed on.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first** by `tests/ids-read-one-way.test.ts`, on Postgres: hidden pages, media, Library items, folders and blueprints were read with a 200 in every form but plain
  upper case, by id, published, with their history, references, domains, notifications, preview address, collections and public access. Blueprints and their folders were deleted.
  Notifications could be set on a hidden page, and validating, sorting and public access passed the check to be refused, or not, by the handler. On SQLite the forms were answered 404, with nothing shown.
- **One place.** `storedUuid` (`@crombolo/core`) reads any form Postgres takes. The contract says which parameters and body fields are ids (`OperationInfo.ids`, from `format: uuid`), and the router puts them in
  their stored form before `authorize` (`withStoredIds`, `packages/api-management/src/stored-ids.ts`). No route is patched on its own, and a new one is covered by its contract.
- **Refused, not passed on.** What isn't an id, such as a version's number, is left as it came. `authorize` refuses an item with no place to anyone not given the whole tree (`givenWhole`). `createNodeLookup` reads ids the same way, for callers outside the router.
- **What changed.** An id that is nowhere answers 403, not 404, to someone with part of the tree or with permissions set on single pages, so it can't be told from one they may not see. A list of ids still leaves
  out what is missing, and `element/batch` now leaves out what has no place. On SQLite the other forms are now read as the id.
- **The routes outside the contract** (history, comments, sharing, analytics, previews) already refused an item with no place. The same test holds them to it.
- **No new command.** `docs/permissions.md`, "How an id is read".
