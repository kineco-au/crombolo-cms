# 973 — Blocks inside areas survive a sync

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want the blocks I put in a grid’s areas to stay there after a release, so that a sync doesn’t empty them.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A page’s blocks name an area by its key. One made in the back office has a random key. The file leaves the key out, and a sync makes another from the names of the data type, the block type and the area (`packages/schema/src/blocks.ts`, `sync.ts`). The page then has blocks in an area nobody knows: the site shows them
out of place, the editor empties the area, and the next save keeps that. `crombolo types rename` of such a block type, or renaming an area, does the same. `161` decided that the keys are derived, and says nothing of keys pages already use.

**Decided while writing this:** the file keeps a key that isn’t the derived one, as it does for types.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A grid with areas made in the back office is the same after a sync, a deploy, a publish and in a workspace’s own copy, and on another site made from the files.
- [ ] Renaming a block type or an area keeps what is in the area.
- [ ] A page whose blocks already name a key the grid no longer has gets them back where the area can be told, and `crombolo content check` (`940`) names the others.
- [ ] The editor never empties an area without saying so.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
