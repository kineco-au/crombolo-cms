# 1021 — Nothing a workspace holds is lost with what it was in

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want what I made or moved in a workspace kept when what it was in goes, so that work isn’t lost unsaid.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

- **A page moved out of one the workspace then deletes, and moved again, is deleted from Main at the publish.** Every step says that it worked. Pages and media. The most serious.
- **What a workspace makes in a page that Main bins, then deletes, is in no list,** or can’t be moved out. So is what it makes in a page it moved and Main then binned.
- **A Library folder deleted in Main takes what a workspace made in it apart:** the item is left with its folder gone.
- **What a workspace bins by itself goes with what it was in,** when that is deleted or moved out after.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What was moved out of something before it is deleted is never deleted with it, however often it is moved, in a workspace and by its publish.
- [x] What a workspace made below something Main bins or deletes stays in the workspace’s lists, is said to have lost its place, and can be moved, published where it goes, or deleted. The same for the Library’s folders.
- [x] What was binned by itself stays in the bin by itself, whatever becomes of what it was in, and can be taken out and undone.
- [x] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/workspace-nothing-lost.test.ts`). Moved out, and moved again once what it was in was deleted: the newer move was recorded after the deletion, and what the workspace has was read in the order things were recorded, so the page counted as deleted.
Main’s deletion put what a workspace had made there at the top level still marked as in the recycle bin, and a Library folder’s didn’t move it at all. What was binned by itself was not read as being anywhere but where Main had it, and the publish passed over it where what it was in was in the bin already.

**Where a workspace has an item is said in one place:** `placesIn`, in `packages/data/src/repositories/workspace-places.ts`. It takes the last thing done to each item, whichever came first, and `goneIn` (`1011`) reads what is deleted from it. The publish does moves first, outermost first, then what is binned, then what is deleted (`inOrder` in `workspaces.ts`), so
nothing goes with what it left.

**What a workspace made in something Main bins or deletes** goes to the top level, marked `orphaned`, and is back in its place when Main restores what it was in: `workspace-lost-places.ts`, called wherever Main bins, restores or deletes a branch or a folder. Where the workspace moved what it was in elsewhere, it stays in that.

It is asked once for each chunk that is deleted, whatever the chunk holds, so emptying a large bin costs no more queries than its test allows (`tests/media-scale-moves.test.ts`).

**Undoing in a workspace** is refused where the item would go with what is deleted there, or into itself (`cannotUndo`), and so is deleting what the workspace made while an item of Main’s was moved into it out of something deleted.

**Binned and moved out again, an item stays as live as it was.** `1011` had it a draft, because the publish binned it on the way. No visitor sees it go, and the editor who took it back didn’t ask for that. `docs/changes.md` no longer has that case.

**In the back office,** Changes on the workspace’s page says *Has lost its place*, with where to go from there. No new screen.

**What the sequences found more of its kind,** each with its own tests, committed failing:

- **What was made in something the workspace took out of Main’s bin** was marked binned when that move was undone, and was in no list. It is at the top, with its place lost, as if Main had just binned what it was in.
- **A package imported into a Library folder that Main then binned** lost its own folder: the publish left its items loose at the top. One whose folder Main *deleted* brought that folder back, at the top. Now what was brought goes to the top in its own folders, and Main’s folder stays as Main has it.

**Runs,** 2026-12-29. SQLite: the story’s tests, all the pairs and the sequences kept, with the files round them. Postgres: the story’s tests and the sequences kept. The last five minutes of sequences did 10,081 and found nothing of this kind; what they found before that is in `1015`, `1017` and `1023`, and below.

**A new cause, with no story yet:** one package imported in a workspace and in Main too (`1016` allows it) is two items under one key. The publish leaves Main’s where it is and says nothing of the workspace’s place, and what is deleted in one of them shows the other’s. It is on the waiting list of `938` under those words.
