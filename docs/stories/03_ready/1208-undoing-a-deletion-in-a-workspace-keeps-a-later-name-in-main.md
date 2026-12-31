# 1208 — Undoing a deletion in a workspace keeps a later name in Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who renames a media item in Main, I want the name to stand when a workspace that once deleted the item and took the deletion back is published, so that my change isn't lost without a word.

## Context

Found 2026-12-31 by the random sequences, run for three minutes on SQLite while `1152` was built, and not from that story. It has not been traced to a file.

**To see it:** `bun run test:sequences --seed 878932324`.

**The steps, on media:**

1. one workspace: import Item
2. one workspace: delete Item
3. Main: import Item
4. one workspace: undo Item
5. Main: change what step 3 made
6. publish the workspace

It says `published: Imported: name is "Changed 1", not "Imported"`: Main's later name is overwritten by the workspace's, and nothing says so. By the test's rule the name is "Changed 1", or the publish asks.

## Plan

1. The seed kept as a sequence, failing, on SQLite and Postgres.
2. Traced: whether the undo in the workspace takes the item's base from before Main's import, so that Main's later change isn't seen as one.
3. Mended where the base is set, and tried for a page and a Library item as well as media.

No operation is added.

## Acceptance criteria

- [ ] The sequence of seed 878932324 is kept and passes on SQLite and Postgres.
- [ ] The same steps for a page and for a Library item keep Main's later change, or ask.
- [ ] What caused it is written here.
- [ ] The release notes have it.
