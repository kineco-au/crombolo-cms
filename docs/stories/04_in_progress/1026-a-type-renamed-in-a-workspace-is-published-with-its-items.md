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

- [x] A test shows each fault first, committed failing.
- [x] A type or data type of any kind is renamed in a workspace and published, with items of it in Main, in the workspace and in the bin, and undone.
- [x] A move through the Management API is in the change of whoever made it, and can be undone.
- [x] A folder renamed or moved leaves nothing behind.
- [x] No publish leaves an item, in the bin or out of it, whose type is gone: it is refused, naming them, or they go with it where that was agreed to.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/types-renamed-published.test.ts`, committed failing: 16 of 17 failed on SQLite. Each fault in Context held. Only a data type’s rename was published already.
- **Known by its key** (`packages/server/src/definition-identity.ts`): the one place that answers which type a file is on a side, by the key it has or the one its name gives. The plan (`workspace-schema.ts`) uses it, so a renamed type is neither removed nor somebody else’s, and its items go with it.
- **Whose move it is:** the Management API’s moves, and its renames and moves of folders, pass on who asked, and each file’s change is recorded as one in *Settings* is (`adapters/schema-files.ts`).
- **Folders** (`type-tree.ts`, `folders.ts`): the database’s folder is itself moved, from *Settings*, the Management API, a publish and an undo. A folder goes along only where all its types went to one that wasn’t there before, so one somebody made on purpose stays. Undoing a move leaves a folder the move had made on the way.
- **Items with their type** (`goes-with.ts`, `workspace-merge.ts`): what a workspace bins and whose type it deletes is deleted for good, last, and named in the publish as *deleted for good, as its type is deleted*. This is what the maintainer decided for an undo in `1013`. It replaces what `604` planned, which left such pages in the bin.
- **An item moved out of what is binned keeps its type,** so the deletion is refused, naming it. It was accepted, and left the item live with no type.
- **`604`** keeps its criteria: the publish names the type and each page, and undoing it brings all of them back. Its test read the page from the bin, and now finds it gone.
- **Runs.** On SQLite, the story’s own tests (17) and 47 files round them. With the stories built after it: all the pairs and sequences of operations (3,049), and on Postgres its own tests and the pairs of types.
