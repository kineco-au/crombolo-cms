# 1013 — A type deleted and made again, or undone with its pages

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 972

## Story

As a developer, I want to delete a type and make it again under its name, so that changing my mind isn’t a server error.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

- **Made again in the same workspace, 500:** the name is let go of in Main alone (`packages/data/src/repositories/content-types.ts`, `#freeAlias`).
- **Undoing a change that made a type and a page of it** deletes the type and only bins the page, which can then be restored with its type gone. A workspace refuses the same undo. Not traced.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A type or data type of any kind deleted in a workspace can be made again there by its name, and publishes.
- [ ] Undoing a change never leaves an item, in the bin or out of it, whose type is gone, and says what it does with each.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
