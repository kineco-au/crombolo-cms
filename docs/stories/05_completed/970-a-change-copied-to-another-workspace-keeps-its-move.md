# 970 — A change copied to another workspace keeps its move

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I moved to stay moved when I copy or move the change to another workspace, so that nothing is lost on the way.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`copyPage` in `packages/server/src/workspace-copy.ts` ignores the answer to its move. A move to the top level names the root, which a workspace may not hold, so it isn’t made, and the answer is success. With *Move* it is then undone in the first workspace too. A move beneath a page only the
first workspace made goes the same way. `workspace-give.ts` handles the top level rightly.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A move to the top level arrives, copied or moved.
- [x] A move beneath a page only the first workspace holds brings that page, or is refused by name with nothing changed in either.
- [x] Nothing in a copy ignores an answer that says no.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** The group *where an item was moved to, copied* in `tests/workspace-copy.test.ts`: both faults as told, copied and moved. Also: a move beneath a page that the second workspace had deleted was lost the same way; what came along stayed there when the item itself was refused; and an item made in the first, copied, moved there and copied again stayed where it was.

**The fix,** in `packages/server/src/workspace-copy.ts`. `plan` asks what an item is in as the workspace has it, so a page only it holds comes along. `placedIn` says where a copy has to move the item, the top level being `null`. `copyPages` reads all of them first, then writes them in one transaction, so none stays where one is refused.
Each answer that says no throws `CopyRefused`: the move's says why, and the others that it can't be copied as it is. One for an item the person may not open doesn't name it.

**Rights.** Moving to the top level asks for that right there (`into` was the root's own key, which stood for nothing).

**Operations of `938`.** A copy between workspaces is not one of its operations, and this adds none: the pairs have one workspace and no second to copy to.

**Runs,** 2026-12-29: `tests/workspace-copy.test.ts` and `tests/workspace-copy-cli.test.ts` with the others that copy a change, on SQLite; the first two on Postgres.
