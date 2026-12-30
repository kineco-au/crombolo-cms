# 1089 — An undo puts an item back by the same rules

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1088

## Story

As an editor, I want an undo to put each thing back where it was by the rules a publish goes by, so that the two never disagree about where something belongs.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 17 stories of 0.117.0 are faults of an undo, most of them an item put back in the wrong place, order or state (`1023`, `1053`, `1054`, `1059`, `1060`, `1070`, `1071`, `1084`). Where an undo puts an item back is worked out in `change-undo.ts`, `change-undo-below.ts` and `packages/transfer/src/revert.ts`, 4,265 lines that took 58 commits in 0.117.0.

## Acceptance criteria

- [ ] Where an undo puts an item back (its parent, its order, the recycle bin, live or not) is asked of the module of `1088`, in Main and in a workspace, for pages, media and the Library.
- [ ] What an undo can't put back is said in the words it is said in now.
- [ ] The kept sequences of the stories named above pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] A change made before the upgrade is undone to the same end after it: what a change keeps is as it was, with no migration.
- [ ] The three files are shorter than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
