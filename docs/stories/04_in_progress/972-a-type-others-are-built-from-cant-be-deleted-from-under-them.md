# 972 — A type others are built from can’t be deleted from under them

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after types, I want a type that others use to be refused when I delete it, so that text doesn’t go from every page.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

In Main’s Settings, deleting a type is refused only if items are made of it (`remove` in `packages/server/src/adapters/content.ts`, `contentCount`). A composition has none of its own, so it is deleted, and with it every value of its fields on every page, live and in history. Undoing it brings the file back and
not the text. Types that use it still import its file. `crombolo types remove` refuses it.

The same gap lets a block type go that pages’ blocks still use, and lets another type take the name of a deleted one whose blocks are in use (`#freeAlias` in `packages/data/src/repositories/content-types.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Deleting a type another is composed of, or whose items are in blocks, is refused, naming what uses it, for page, media, member and block types.
- [ ] The back office, the management API and the command line give the same answer from the same check.
- [ ] Its name isn’t taken by another while blocks use it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
