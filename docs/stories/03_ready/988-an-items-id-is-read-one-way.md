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

- [ ] A test shows each fault first, committed failing.
- [ ] An id in any other form is refused, or read as the same id by everything that sees it, before anybody’s rights are asked.
- [ ] A test on Postgres sends each form to every route that takes an id, as somebody who may not see the item.
- [ ] An item whose place can’t be found is refused to anyone who isn’t given the whole tree, not passed on.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
