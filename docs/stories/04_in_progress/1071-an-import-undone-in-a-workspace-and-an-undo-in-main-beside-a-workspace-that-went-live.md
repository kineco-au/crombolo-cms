# 1071 — An import undone in a workspace, and an undo in Main beside a workspace that went live

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1070

## Story

As an editor, I want an undo to put back what was there whatever was done in between, so that the order of my pages and what is in the bin are what I expect.

## Context

Found by the sequences of `938` on the branch of `943`, 2026-12-30. Each fails every time, for pages and media, on SQLite and Postgres, and on `main` before that branch.

- **Seed 603341603:** `one workspace: import Item`, `one workspace: undo what step 1 made`, `Main: import Item`, `one workspace: bin what step 3 made`. The imported items are in the workspace's bin, where the rule expects them gone. It is probably the rule, which seems to go on saying that the workspace made them (`madeThere`).
- **Seed 603343387:** `one workspace: sort Item`, `Main: move Item`, `one workspace: go live`, `Main: move Above`, `Main: undo step 3`. In Target the order is Within, Item, Above, where the rule expects Within, Above, Item. Without `move Above` it passes.

For each it is settled first whether the product or the rule is wrong.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A test shows each fault first, committed failing.
- [ ] Both sequences are kept by name and pass, and the docs say what happens in each.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
