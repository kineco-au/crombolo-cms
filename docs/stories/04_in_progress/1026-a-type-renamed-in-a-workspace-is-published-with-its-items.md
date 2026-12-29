# 1026 — A type renamed in a workspace is published with its items

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to rename a type in a workspace and publish it, so that I don’t have to do it in Main.

## Context

Found while `998`, `1008` and `1013` were built, 2026-12-29. The first was seen in a test. The rest are from reading alone: reproduce each first, and say so where one doesn’t hold.

- **A type renamed in a workspace that has items can’t be published:** *The type "early" is removed, but 1 item(s) are made of it* (`packages/server/src/workspace-schema.ts`, about 1357 and 1498). Rename a type in a workspace, make a page of it there, and publish.
- **Moving a type, a data type or a folder of them through the Management API** is recorded as nobody’s change, though a move in *Settings* is somebody’s (the `ByIdMove` handlers in `packages/api-management/src/handlers`).
- **A folder renamed in *Settings*** may leave its old folder behind in the database, empty (`settle` in `packages/server/src/type-tree.ts`).
- **A publish that bins pages and deletes their type** may leave them in the bin with their type gone.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A type or data type of any kind is renamed in a workspace and published, with items of it in Main, in the workspace and in the bin, and undone.
- [ ] A move through the Management API is in the change of whoever made it, and can be undone.
- [ ] A folder renamed or moved leaves nothing behind.
- [ ] No publish leaves an item, in the bin or out of it, whose type is gone: it is refused, naming them, or they go with it where that was agreed to.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
