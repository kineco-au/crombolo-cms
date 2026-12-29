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
- **Media,** from the branch of `1017`, seen once: `one workspace: bin Target`, `another: move Above`, `Main: bin Above`, `another: make Above`. What was made is in the bin and no list shows it.
- **Media,** the same: `Main: import Item`, `Main: undo step 1`, then `move`, `make` and `bin` in one workspace, each on what step 1 made. They are out of the bin and in no list.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] After each of the two, everything is in the tree or in the recycle bin, in the workspace and in Main, and can be opened and restored from there.
- [x] The same holds for pages, media and Library items, whichever of the three it was found with.
- [x] Both are kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** All four sequences failed as written when replayed by hand. `tests/in-some-list.test.ts` had 10 of 12 failing, and seven kept sequences failed with `in-no-list`.

**Two causes**, both of what a workspace made in an item of Main's:

- `#recordRemoval` (`packages/data/src/repositories/documents.ts`) took binning again what is directly in Main's bin for no change, though the workspace had made something in it. It is a change now where the workspace has something in it (`holdsOwn`), and what it made goes along, marked as in the bin.
- `keepFromBin` (`workspace-lost-places.ts`) found what was made in a branch by its path alone, and so missed what was made in an item that a workspace had *moved into* the branch. It follows the moves now (`madeThrough`), and `putBackMade` does when Main restores it.

Dropping one move under Changes settles what was made in the item too, as undoing it did. The recycle bin's lists (`GetRecycleBin…Root` and `…Children`, for the three kinds) ignored the workspace they were read in. They answer for it now: Main's bin, with what the workspace has there of its own. Restoring and emptying it stay Main's.

**At the publish**, what is binned again is moved out while what the workspace made or moved goes into it, and back in the same transaction (`binnedAgain`, `packages/content/src/workspace-merge-run.ts`). It was refused otherwise: nothing goes into, or live in, what is in Main's bin.

**Library items** can't show either fault: they are made in folders, which are Main's and aren't moved or binned in a workspace. Their recycle bin list is read as the others are.

**Restored from there:** in a workspace that is *Move to…*, as before. *Restore* stays refused there, as the recycle bin is Main's.

**Operations** (`938`): none is added. The sequences are kept as *made in what was taken out of the bin, then binned again*, *made in what an undone import brought, then binned again*, *made in what was moved into what another workspace bins* and *made in what Main binned, moved into what another workspace bins*.
