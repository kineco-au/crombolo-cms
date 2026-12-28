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

- [ ] A test shows each fault first, committed failing.
- [ ] A page made and binned in one edit is in the recycle bin after that edit is undone, or gone if it was deleted for good.
- [ ] A workspace’s version is shown, compared and kept wherever it is listed, by whoever may open the workspace, and by nobody else.
- [ ] A rule left as it is now is named in the preview and the answer.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
