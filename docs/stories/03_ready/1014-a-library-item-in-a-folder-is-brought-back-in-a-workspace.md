# 1014 — A Library item in a folder is brought back in a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want to bring back a deleted Library item that was in a folder, so that a workspace can undo its own deletion.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

25 pairs. It is refused with *An ancestor is not published*, as a folder never is (`packages/data/src/repositories/documents.ts`, about 1847, reached from `packages/server/src/adapters/elements.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An item in a folder, at any depth, is brought back in a workspace as one at the top is, and its state is what it was.
- [ ] Where what it was in is gone too, the answer says so.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
