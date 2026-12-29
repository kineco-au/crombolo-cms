# 1060 — An undo in Main after a later step leaves things as they were, or is refused

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1053

## Story

As an editor, I want an undo to put back what it undoes or say why it can't, so that it never takes a live page down or puts an item somewhere else without a word.

## Context

Found by the sequences of `938` on the branch of `1053`, 2026-12-29. Each was replayed and happened again, on SQLite. None is traced to a line.

- **Pages:** `Main: bin Item`, `Main: move Below`, `Main: undo step 1`. Below and Deep are no longer served. For the Library the undo is refused.
- **Media:** `Main: bin Item`, `Main: restore Item`, `Main: bin Above`, `Main: undo step 2`. Item ends up in Above, in the recycle bin, not at the top. For pages and the Library it is refused.
- **Pages:** `one workspace: bin Deep`, `Main: bin Below`, `one workspace: go live`, `Main: undo step 2`. Deep stays in the bin, at the top. For media there is nothing to undo.
- **Pages and Library:** `Main: bin Above`, `Main: change Deep`, `Main: delete Deep`, `Main: undo step 1`. Deep serves nothing. This may be a rule of the test's that is wrong, as a later step deleted Deep.

Start at `undoInTheWay` in `packages/server/src/change-undo.ts` and at `packages/transfer/src/revert.ts`. The kinds answer differently, so for each it is settled first which is right.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] For each of the four, `docs/changes.md` says what the undo does, the same for pages, media and Library items, or why a kind differs.
- [ ] An undo that can't put everything back is refused, naming what is in the way, and changes nothing.
- [ ] The four are kept by name among the sequences and pass.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
