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
- [x] A type goes though items of it are in the recycle bin, and they stay there (decided by the maintainer, 2026-12-29). The publish names them, and says that they can’t be restored until the type is back. Restoring one without its type is refused, naming the type and how to have it back, and one is never shown or restored with no type. An item out of the bin, in a draft or an open workspace, still stops the deletion, named. The same by a sync, *Settings* and a change from another site.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/types-renamed-published.test.ts`, committed failing: 16 of 17 failed on SQLite. Each fault in Context held. Only a data type’s rename was published already.
- **Known by its key** (`packages/server/src/definition-identity.ts`): the one place that answers which type a file is on a side, by the key it has or the one its name gives. The plan (`workspace-schema.ts`) uses it, so a renamed type is neither removed nor somebody else’s, and its items go with it.
- **Whose move it is:** the Management API’s moves, and its renames and moves of folders, pass on who asked, and each file’s change is recorded as one in *Settings* is (`adapters/schema-files.ts`).
- **Folders** (`type-tree.ts`, `folders.ts`): the database’s folder is itself moved, from *Settings*, the Management API, a publish and an undo. A folder goes along only where all its types went to one that wasn’t there before, so one somebody made on purpose stays. Undoing a move leaves a folder the move had made on the way.
- **What is in the bin waits for its type.** Decided by the maintainer, 2026-12-29: nothing is deleted for good because its type goes, as `604`, `430` and `1041` have it. It was first built the other way, deleting what the publish binned, and that is taken out. `ContentTypeRepository.itemsStaying` gives the items that keep a type, and `itemsWaiting` those in the bin, which every way of deleting a type asks. An item an open workspace takes out of the bin counts as out of it.
- **The refusal to restore** is in one place, `whyNotOutOfBin` in `packages/data/src/repositories/binned-types.ts`. Restoring, moving out of the bin in Main or in a workspace, a publish, an undo, an import and the command line all go through it, for pages, media, Library items and folders with one in them. What brings types back after its items, the undo of a change and putting back a replaced site, asks it once they are back, or first, of the types there will be (`1041`).
- **The type back,** by its undo, its file or a type of its name made again, the items can be restored. An undo of the publish brings back both. What `1013` decided stands: an undo that takes a type away deletes the items that came with it.
- **What the second round’s tests showed.** `tests/types-of-binned-items.test.ts`, committed failing: all 17 failed on SQLite, as a type with items in the bin could not be deleted at all, in *Settings*, in a workspace or by a sync.
- **An item moved out of what is binned keeps its type,** so the deletion is refused, naming it. It was accepted, and left the item live with no type.
- **`604`** keeps its criteria and its test as it was: the page is in the bin after the publish, and the undo brings back it and its type.
- **Runs.** On SQLite, 264 files round the story, all the pairs and sequences of operations with them. On Postgres, 46 files, with the pairs of types.
