# 1132 — Emptying the media bin keeps what a workspace made there

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 961, 1021, 1050

## Story

As an editor working in a workspace, I want the pictures I uploaded into a folder to outlive that folder in Main, so that somebody emptying the recycle bin doesn't delete my work.

## Context

A review of 0.117.0 on 2026-12-30 read it from the code:

1. In Main, put a media folder in the recycle bin.
2. In a workspace, move the folder out of the bin and upload pictures into it.
3. In Main, run `crombolo recycle-bin empty --media`.

The pictures were deleted for good with their files, and the workspace was told only that the folder is gone. Pages in the same place go to the workspace's top level as having lost their place, and so did media deleted one item at a time. The command deletes in parts since `943`; the job that empties a bin of more than 5,000 items did so before.

## Acceptance criteria

- [x] A test shows the fault first, committed failing. — `tests/media-bin-emptied-beside-a-workspace.test.ts`: the pictures were gone in all five ways of emptying it.
- [x] What a workspace made there is at its top level, marked as having lost its place, with what is in it and its files. — By the command, with `--permanently`, by the job, and by both a part at a time.
- [x] So is what the workspace adds between two parts of the job.
- [x] The job's progress counts only what it deletes.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`: they delete from the bin one item at a time, and the fault was in deleting in parts.
- [x] No new `crombolo` command: `crombolo recycle-bin empty` is the one mended. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`emptyInChunks` (`packages/content/src/media-operations.ts`) chose everything under the binned folder, a workspace's own items among it, and an item that is itself being deleted is not lifted out first (`madeIn`, `workspace-lost-places.ts`). It now chooses Main's items alone. Deleting what a workspace's item is in lifts it to the top, as it does for pages.

The Library has no such case: its folders are Main's, and a workspace makes nothing in one that is in the bin.

**Since `1150`** a workspace can't move a folder out of Main's bin, and the test began that way. A workspace still comes to have one that is in Main's bin somewhere else, and the test has each of the five ways of emptying it after each of these:

- moved in the workspace before Main deleted it;
- taken out of the bin there on 0.117.0, in a workspace still open;
- brought back there by undoing its deletion in a workspace.
