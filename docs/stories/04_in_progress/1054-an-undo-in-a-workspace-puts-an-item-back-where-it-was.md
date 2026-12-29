# 1054 — An undo in a workspace puts an item back where it was

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1018, 1039

## Story

As an editor, I want what I undo in a workspace to go back where it was before, so that nothing ends up somewhere I never put it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`. The first is from its last run. The others were seen once, on earlier commits, and not tried again.

In fewest steps:

- **Media:** `one workspace: move Deep`, `one workspace: bin Target`, `one workspace: undo Deep`. Deep ends out of the bin, in Below.
- **Media:** `one workspace: move Item`, `one workspace: bin Target`, `one workspace: undo Item`. Item is out of the bin, in Above. Probably the same.
- **Media:** `one workspace: delete Below`, `one workspace: move Item`, `Main: bin Item`, `one workspace: undo Below`. Deep is out of the bin.
- **Pages:** `one workspace: move Deep`, `Main: bin Deep`, `Main: bin Target`, `one workspace: undo Deep`. Deep ends at the top.
- **Pages:** `one workspace: make Members`, `one workspace: delete Members`, `Main: bin Members`, `one workspace: undo Members`. What was made is there again.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each is tried again on `main` first, and settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [ ] An undo in a workspace leaves each item where it was before what is undone, or is refused and names why, for pages, media and Library items.
- [ ] Each is kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
