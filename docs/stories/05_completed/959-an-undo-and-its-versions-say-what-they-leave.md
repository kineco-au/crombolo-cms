# 959 — An undo and its versions say what they leave

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 955

## Story

As an editor, I want an undo to say what it left alone, and a version I can see listed to open, so that I am not left guessing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A page made and binned in one edit comes back as a draft when that edit is undone, though it wasn’t there before it (`removedBy` in `packages/data/src/repositories/changes.ts`).
- A version made in a workspace is listed there, and can’t be shown or kept: `pageVersion` in `packages/server/src/undo.ts` takes no workspace.
- An access rule changed since is rightly left, and nothing says so (`rulesPutBack` in `packages/transfer/src/revert.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A page made and binned in one edit is in the recycle bin after that edit is undone, or gone if it was deleted for good.
- [x] A workspace’s version is shown, compared and kept wherever it is listed, by whoever may open the workspace, and by nobody else.
- [x] A rule left as it is now is named in the preview and the answer.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What was there already.** `1018` leaves a page made and binned in one edit in the bin, and shows and compares a workspace's version; `1060` names the rule left (`tests/undo-never-opens.test.ts`, preview and answer).

**The faults first,** on SQLite, in `tests/undo-leaves-nothing-out.test.ts` and `tests/workspace-kept-in.test.ts`:

- A page made and deleted for good in one edit came back as a draft when that was undone, with nothing said.
- A version a workspace saved could be shown and compared there, and keeping it from the back office or the Management API answered 404. Over the remote protocol it worked.
- Keeping a version of a Library item did nothing, in Main too: the back office sends `preventCleanup` in the address, and only the body was read.

**What changed:**

- **Made and deleted for good** (`removedBy`): where the edit made the page and everything below it, the change marks what it keeps `madeHere`. The undo doesn't make those again, names them as *Not back, as this change made it too*, and goes through. This replaces what `1018` chose, that such a page comes back as that was the only way to it: its text is still kept with the change.
- **Nothing else is lost by it.** A move closes the edit, so a page that was there before and was moved below the new one is deleted by a change of its own, whose undo brings back both. If anything below was not made by the edit, nothing is marked.
- **Kept in a workspace:** both operations that keep a version are answered in the workspace named (`WORKSPACE_OPERATIONS`), so only someone who may open it reaches its versions. In a workspace waiting for approval they are refused, as every change to it is. `tests/pages-in-a-workspace.test.ts` listed keeping as Main’s alone, *only Main’s versions are cleaned up*; that is still so, and the mark is now there on a workspace's version as the criterion asks.
- **Library items:** the value in the address is read, and the body still is where the address has none.

**Operations of `938`:** none is new.
