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

- [x] A test shows each fault first, committed failing.
- [x] A grid with areas made in the back office is the same after a sync, a deploy, a publish and in a workspace’s own copy, and on another site made from the files.
- [x] Renaming a block type or an area keeps what is in the area.
- [x] A page whose blocks already name a key the grid no longer has gets them back where the area can be told, and `crombolo content check` (`940`) names the others.
- [x] The editor never empties an area without saying so.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the tests showed.** `tests/grid-areas.test.ts`, before the fix: a sync gave both areas of a grid made in the back office new keys, the file said none, and the page's blocks were in areas the grid did not have. A
rename of the block type, a rename of an area, a publish followed by a sync, and a site made from the files did the same. In the browser (`tests/browser/blocks/block-grid.browser.ts`) adding a block beside it and
saving emptied the area for good. All of the reading's finding held.

**Keys.** An area in a file may say its `key`, written only where it isn't the derived one. `compileBlocks` takes the file's key, then the site's for the area of that alias, then that of the one area left on each side (a rename),
then the derived one. A site preparing a release that older servers still read takes its own first. `crombolo types rename` writes the keys derived from the old alias. No schema hash changes for a grid whose keys are all derived.

**What pages hold.** `packages/core/src/grid-areas.ts` matches a value's areas to the grid's as it is read, for the site, the editor, the API and validation, at any depth of blocks. A data type's save records the keys its areas had
(`earlierKeys`, in the database's config alone). Areas lost to an earlier release's sync left no record: they are matched by order, only where the grid's own left-over areas have derived keys, there are as many on each
side, and each may hold the blocks. Nothing is rewritten until the page is saved, so no migration.

**What can't be told.** `crombolo content check` has a new kind, `area-gone`, once for a field with how many blocks. The editor no longer empties such an area: the block says "1 block is in an area that is gone", and
deleting that block is what removes them. That is a commit on the fork of Umbraco's client.

**Not done.** Blocks in a gone area can't be moved from the editor to another area: that needs a new control.
