# 1070 — An undo puts an item back in its order beside a copy made since

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1059

## Story

As an editor, I want an undo to put a page back where it was among the others though somebody has copied a page there since, so that the order of a menu doesn't change by itself.

## Context

Found by the sequences of `938` on the branch of `943`, 2026-12-30: Postgres, seed 501216999. It happens on SQLite too, 3 times of 3.

In Main: `move Target`, `undo step 1`, `copy Within`, `undo step 2`. Target comes back after the copy, where it stood before it. Without the copy it comes back rightly. The cause isn't found; `1059` mended the same after a later sort (`givingWay` in `packages/transfer/src/order.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The sequence is kept by name, committed failing first, and it is settled whether the product or the rule is wrong.
- [ ] Target is back before what was put after it since, for pages, media and the Library, from the back office, `crombolo revert` and in a workspace alike.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938, and no command is needed. The docs say it where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
