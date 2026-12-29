# 1065 — What is below an item in the bin stays with it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1060

## Story

As an editor, I want what went to the recycle bin with an item to stay with it there, so that a later step doesn't bring it back or tuck it into something else.

## Context

Found by the sequences of `938` on the branch of `1060`, 2026-12-29. Each was replayed on SQLite, and is the same with the code before that branch. None is traced to a line.

- **Pages and media:** `one workspace: bin Item`, `one workspace: move Item`, `Main: bin Item`, `one workspace: move Item`, then the workspace is published. What is below Item comes out of Main's bin, where the rule expects it to stay.
- **Library:** `Main: bin Item`, `Main: bin Newer`, `Main: undo step 1`, `Main: undo step 3`. Newer goes back to the bin inside Item, not by itself at the top.
- **Pages:** `Main: make Members`, `Main: bin what step 1 made`, `one workspace: copy what step 1 made`. The copy is for the group Friends only, where the rule expects anyone. `1010` made a copy for the people its page is for, so this may be the test's rule.

For each it is settled first whether the product or the rule is wrong.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The three are kept by name among the sequences and pass, and the docs say what happens in each.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
