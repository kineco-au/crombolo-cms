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

- [x] A test shows each fault first, committed failing.
- [x] Both sequences are kept by name and pass, and the docs say what happens in each.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** Both seeds failed as described. Of the four tests in `tests/sort-of-what-was-moved.test.ts` two failed first, and both kept sequences, for pages and media.

**603341603: the rule was wrong.** The import is undone in the workspace and then made in Main, so the items are Main's. Binned in the workspace, they are in its recycle bin until it is published, as `docs/workspaces.md` says of anything of Main's. The rule went on saying that the workspace made them.
Now what Main has is no longer the workspace's own, undone there or not (`gained` in `tests/support/operation-sequences.ts`).

**603343387: the product was wrong, and not the undo.** A workspace put Item in order, and Main then moved Item to Target. The publish gave Item the number it had in the order of the place it had left, among the items of Target. The undo put back what the publish had left, which was already out of order.
An order given in a workspace is of what the item was in. So:

- the publish leaves out one Main has moved elsewhere since, and doesn't say it was put in order (`reorder` in `packages/content/src/workspace-merge-run.ts`);
- the workspace shows it where Main has it (`placesGiven` in `packages/data/src/child-order.ts`), and so does what an undo reads (`orderShown` in `packages/server/src/staging-again.ts`);
- moved back in Main before the publish, it takes the place it was given.

The rest are put in the order they were given, as before.

**A rule more.** Nothing compared Main's order after such a publish, so the fault was only seen once something was undone. `reordered` in `tests/support/operation-rules.ts` now says where a publish changes Main's order in a place the workspace gave none in.

**Kept** as *imported and undone there, imported in Main, then binned there* and *put in order there, moved in Main, published, another moved there, then the publish undone*. **Operations of `938`:** none is new.
