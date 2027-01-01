# 958 — A change reopened as a workspace holds all of it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who undoes a change to carry on with it, I want the workspace to hold everything the change did, so that publishing it again gives me what I had.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`crombolo revert --to-workspace` (`reopen` in `packages/server/src/changes-api.ts`) writes files and pages alone. Library and media items, deletions, moves, orders and access rules are left out, unsaid. Pages the change made are in
the recycle bin by then, so the workspace edits a binned page. It runs after the undo has committed and in no transaction, so a failure leaves the undo done, half a workspace, and an error for an answer.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The workspace holds everything the change did: pages, media, Library items, dictionary words, deletions, moves, orders and who may see what.
- [x] Published, it leaves Main as the change had. What can’t be held is named in the answer.
- [x] The undo and the workspace are made together or not at all.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/reopened-whole.test.ts`, and `tests/undo-leaves-nothing-out.test.ts`, *reopened, a change brings each kind of thing it changed*. All failed first: only pages came, the words clashed with Main’s when it was
published, and with the workspace refused the undo stood by itself, answered 500.

- **What it holds:** `reopen` (`changes-api.ts`) reads the undo just made and holds the undo of that in a workspace (`reopenedInWorkspace`, `change-undo.ts`), the same way an undo is held in one. So it has all an undo has, and publishing it leaves Main as the change did.
- **Together or not at all:** it runs in the undo’s own transaction, under the schema’s lock, last before the commit. What can’t be held as it was refuses the whole with why. The copy of Main’s files is read there too (`takeCopy`, `workspace-schema.ts`).
- **Not held, and named in `left`,** by the preview too (`?toWorkspace=true`): a workflow, a member type, a Library folder.

**Operations of `938`:** none is new. The pairs and sequences undo in Main and in a workspace; reopening is the undo of an undo held in a workspace, and has its own tests.

**Taken out by `1119`, 2026-12-31,** as the maintainer decided: an undo is a change to publish, and undoing that undo brings the work back, so nothing reopens it.
