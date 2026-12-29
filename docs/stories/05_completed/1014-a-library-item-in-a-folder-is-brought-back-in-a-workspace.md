# 1014 — A Library item in a folder is brought back in a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want to bring back a deleted Library item that was in a folder, so that a workspace can undo its own deletion.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

25 pairs. It is refused with *An ancestor is not published*, as a folder never is (`packages/data/src/repositories/documents.ts`, about 1847, reached from `packages/server/src/adapters/elements.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] An item in a folder, at any depth, is brought back in a workspace as one at the top is, and its state is what it was.
- [x] Where what it was in is gone too, the answer says so.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** `tests/library-item-brought-back.test.ts`: refused in a folder, at any depth, and done at the top. Only for an item that is down in Main: one taken down in the workspace alone came back already. With its folder in the bin or deleted, the answer was *There is no such page*.

**The fix.** `#ancestorsPublishedInWorkspace` (`packages/data/src/repositories/documents.ts`) passes over what is above and is neither live nor down, a Library folder, as the same question in Main does.

**What is gone.** `whereBinned` (`packages/server/src/publishing.ts`) names the folder in the bin, only to somebody who may publish the item. A deleted item leaves nothing that says what it was in, so the answer says that it, or what it was in, was deleted.

**Runs,** 2026-12-29: its own tests, the pairs of the Library in a workspace and across, the kept sequences and `tests/publishing*.test.ts`, on SQLite. On Postgres its own and the pairs.
