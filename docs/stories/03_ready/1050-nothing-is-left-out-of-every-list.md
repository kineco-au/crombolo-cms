# 1050 — Nothing is left out of every list

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1015, 1039

## Story

As an editor, I want whatever I made or moved to be somewhere I can find it, so that a deletion beside it doesn’t lose it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`. Not yet tried on `main` without it. Of the kind `1021` closed.

Two sequences end with an item in no list: not in the tree, and not in the recycle bin. `crombolo content check` names both as `in-no-list`.

- **Media, seed 866119323:** `Main: bin Below`, `one workspace: move Below`, `one workspace: make Below`, `one workspace: bin Below`. What was made in it is in no list. By reading, `#recordRemoval` in `packages/data/src/repositories/documents.ts` drops the move of what is in Main’s bin and leaves what was made below it.
- **Pages, seed 795301347:** `another: move Members`, `Main: bin Item`, `one workspace: bin Target`, `another: make Members`, and then “one workspace” is published.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After each of the two, everything is in the tree or in the recycle bin, in the workspace and in Main, and can be opened and restored from there.
- [ ] The same holds for pages, media and Library items, whichever of the three it was found with.
- [ ] Both are kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
