# 1059 — An undo puts an item back in its order after a later sort

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017

## Story

As an editor, I want undoing a deletion to put the page back where it stood among the others, so that undoing doesn't quietly change the order of a menu.

## Context

Found by the sequences of `938` on the branch of `1050`, 2026-12-29, on SQLite. Both fail the same way with the product code from before that branch.

Two sequences end with an item back in the wrong order, for pages and not for media:

- **Seed 351938555:** `one workspace: delete Down`, `Main: delete Never`, `one workspace: go live`, `Main: sort Below`, `Main: undo step 2`. Never comes back before Below; the rule expects it after.
- **Seed 351939881:** `Main: bin Down`, `another: sort Below`, `another: go live`, `Main: undo step 1`. Down comes back before Below; the rule expects it after.

Not traced. `packages/server/src/change-undo.ts`, where it uses `backTo.sortOrder`, is the place to start. Not yet settled either: whether the product or the test's rule is wrong. Pages and media differ, so one of them is.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What the order is after an undo that follows a later sort is written down in `docs/changes.md`, the same for pages, media and Library items.
- [ ] Both sequences are kept by name and pass, in Main and with the sort published from a workspace.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
