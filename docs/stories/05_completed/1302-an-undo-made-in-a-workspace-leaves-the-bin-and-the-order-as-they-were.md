# 1302 — An undo made in a workspace leaves the bin, what the change made and the order as they were

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who undoes a change, I want the site to be as it was before that change, so that nothing comes out of the recycle bin, stays behind or moves without anybody saying so.

## Context

Found 2027-01-01 as the tests of undoing were brought to `1119`, where every undo is a change to publish. All were run on SQLite. The first four and the sixth came with `1119`: the same tests pass on the release's branch without it, where Main was put back at once.

| Done in a workspace, published, and undone | After the undo | It should be |
|---|---|---|
| 1. An item that was in the recycle bin taken out into a page, which is then binned | The item and all below it are out of the bin, in that page, as drafts | In the bin, at the top |
| 2. A page made, copied or imported into another, which is then binned | The made page is in the other, as a draft | In the recycle bin |
| 3. An item deleted, put in order, or taken out from among others, and what they are in binned | They are in another order | The order they were in |
| 4. An item binned that Main has binned since with what it is in | Refused: “Nothing it changed is left to undo. Left where it is in the recycle bin, as it is moved there in Main only” | Back in what it was in, in the bin |
| 5. A media item in the recycle bin deleted for good (undone at once), and that undone in its turn | Refused: “Nothing it changed is left to undo.” | Gone again |
| 6. A page live with a draft beside it, from before 0.118.0, deleted for good. A second site takes that, and then the undo | The second site has a conflict, “was changed here since”, though nobody touched it there | As on the first |

The first three are the same for pages and media, and the answer says nothing of them.

- **1** can't be done by this release alone: a workspace may not take out what is in Main's bin. A workspace that 0.117.0 left can hold it.
- **2, 3 and 4** can be done today.
- **5** is older than `1119`. Before it the undo of the undo answered 200, and the media item was still in the recycle bin. Pages and Library items are to be tried again once 1 and 2 are mended: in the try, the first undo put nothing back.
- **6** loses nothing. It is a story of its own, `1326`.

An undo of an import took no Library folder either. `1293` mends that.

Decided:

- An undo is a revert of the whole change. It takes the folders an import made, where nothing else is in them by then. Where something else is, the folder stays and the answer names it.
- An undo that only puts things back within the recycle bin is done at once, as one that only puts things back in it is. This was so before `1119`, so it is no new rule.
- An undo of an undo brings back what the first change made, the recycle bin included.

## What to build

1. What an undo brings back is decided as a function of what was read, in its own file with a table of cases. What was in the recycle bin before the change is in it after its undo, and so is what the change made. The answer names both.
2. The order among the others is as before the change.
3. An undo that only moves things within the recycle bin is done at once, and answers what it did.
4. An undo of an undo that put something back in the bin deletes it again.
5. An undo takes the blueprints' folders the change made, as it takes Library folders. They have no recycle bin, so the undo's workspace holds their deletion. Today they stay (`foldersTaken` in `library-folder-change.ts` passes over them), and an import of nothing but such folders answers “Nothing it changed is left to undo.”
6. Where a later change stands in the way that is undone already, the refusal says what of the item is different, in place of asking for that change to be reverted: “Can't be reverted: who can see "Offers" has changed since. Put that back first, then revert.”
7. A change whose undo is published offers no *Undo*, in the back office and in what `crombolo changes` lists as undoable. Its page says “Undone by Undo Hours …” and still offers *Undo*, which answers only “Changed again since”. `mayUndo` (`packages/server/src/changes-api.ts`) asks what somebody may do, and not whether an undo stands. `1119` mended the same where changes are brought from another site: one undone there, and undone here by a published undo, was named “still here” (`changesLacked` in `packages/cli/src/support/bring-changes.ts`).
8. `docs/changes.md` says one thing of folders: an undo takes those the change made. It also says today that an undo in a workspace leaves them.
9. **What another moved since is asked about before it is deleted** (row M8 of `docs/places.md`, decided by the maintainer 2027-01-01, taken from `1088`). One question says where it went. Yes deletes it from there. No is *Undo change* on the item in the workspace, and the question says so. What was accepted before the move, or for another place, is asked again. Accepting by kind (`page-deleted`) says yes to any deletion, this one too.
10. **A Library folder moved or renamed while its deletion waits** goes from where it is, as it does today, and the answer says so (row M31, decided the same day). It stays, and is named, where something was put in it since. An item moved out of it is asked about, as in 9.

Number 6 of the table above is `1326`.

**Provisional words:**

- “Offers was moved to Shop. Delete it anyway?”: **approved by the maintainer, 2027-01-01.** As a sentence, still provisional: “"Offers" was moved to "Shop" in Main since. Delete it anyway? It goes to the recycle bin from there, with the 6 pages below it. To keep it there, undo its deletion in the workspace.” It is “to the top level”, or “elsewhere” for whoever may not open *Shop*.
- A Library folder, **approved by the maintainer, 2027-01-01**: “The folder "Testimonials" was moved to Marketing. It will still be deleted.”, “… is now called "Quotes". It will still be deleted.”, “… is now called "Quotes", and was moved to Marketing. It will still be deleted.”, and for whoever may not open it, “… has another name now. It will still be deleted.” Once published, the ending is “It was deleted.” Where it will stay, only that is said: “The folder "Quotes" stays, as something else is in it.”
- “In the recycle bin again, as before: …” and “To the recycle bin, as this change made it: …”
- “"Undo Hours" has undone this already. To have it back, undo "Undo Hours".”
- A change that can't be reverted, as an item isn't as it left it though what came after is undone already, has a sentence for each thing that is different, all six **approved by the maintainer, 2027-01-01**:
  - who may see it: “Can't be reverted: who can see "Offers" has changed since. Put that back first, then revert.”
  - its name: “Can't be reverted: the name of "Offers" has changed since. Put it back first, then revert.”
  - its place: “Can't be reverted: "Offers" has been moved since. Move it back first, then revert.”
  - unpublished since: “Can't be reverted: "Offers" has been unpublished since. Publish it again first, then revert.”
  - published since: “Can't be reverted: "Offers" has been published since. Unpublish it first, then revert.”
  - its text or fields: “Can't be reverted: "Offers" has changed since. Put it back first, then revert.”
- “The folders of blueprints are the site’s, and are changed in Main.”

**Commands.** None is added: `crombolo revert` goes through the same route. **Operations.** None is added. The pairs and sequences of `938` hold an undo to these rules.

**Before the mend** (SQLite, 2027-01-01), the new tests failed for pages and media alike: what was made in something then binned, what was taken out of the bin into it, and the order of what comes back. So did the undo within the bin (409), the blueprints' folders, an undo still offered while its undo stands, and a media item deleted from the bin and undone twice. On 0.117.1 a page, media item or Library item moved by one workspace and deleted by another went from its new place with nothing said.

## How it was built

- **What an undo leaves in the bin** is decided in `packages/server/src/undo-to-bin.ts`, and what is said where an undo is undone already in `undone-since.ts`. Both have a table of cases in `tests/undo-to-bin.test.ts`.
- **What was moved from the site into something the change made** goes back where it was, with all in it, though what it was moved into stays in the bin (`stayingIn`).
- **The question of a deletion** is in `packages/content/src/deleted-after-a-move.ts`. Each reader is told the place by what they may open. Somebody who may no longer change the item where it is now is refused, 403, as for any other item, and is told no place.
- **A folder's old name** is what was kept as its deletion was asked for (`nameThen`, `workspace_pending.name`), so there is no migration.
- **Deleted from the bin.** Media deleted there by hand has a change of its own. A page or a Library item has one only as the days of the bin pass, where no change had binned it. That is how the tests delete those.
- **Undone, undone back, and undone again.** The browser test found that *Undo* came back on the first change but was refused when pressed: as changed since. It was so for anything that change had made or binned, and not for what it had changed or moved. What stood in the way was the pair that had cancelled each other out: an item in the bin was passed over, and one out of it again was read as moved. `standsAsLeft` (`later-runs.ts`) now decides it, with a table of cases in `tests/undo-of-an-undo.test.ts`. For media and Library items the audit's *Restore* counted as a move too (`checkRevert`, `packages/transfer/src/revert.ts`).
- **A Library folder an import made,** deleted since, and that deletion undone: undoing the import was refused, as a folder has no versions to compare (tried on SQLite, 409). `folderSinceLeft` (`later-runs.ts`) compares its name and place with what the deletion kept of it. Renamed or moved since, it is refused still (`tests/import-empty-folders.test.ts`).
- **What is different** is read by `sinceLeft` (`later-runs.ts`), as `isAsLeft` and what is free again read it, and decided by `differencesOf` (`differs-since.ts`), with a table of cases in `tests/undo-to-bin.test.ts`. `differsSince` answers it for the refusal. Published at another version counts as its text, where neither its name nor its text differs. It is *unpublished* or *published* since only where no language is published now, or none was; with some of its languages it has changed. Somebody who may not open the item is told only that it has changed, as is anybody of a file. Pages and Library items have no times of their own since `1122`, so there is no sentence for those. Before, the refusal named the later change and its undo, and nothing of what was different (`tests/cannot-be-reverted.test.ts`).
- **Not in it:** an item moved since stops a revert of its text alone too. That it needn't is part of `1347`.
- **Not in it:** a Library folder that went from the bin as its days passed, in no change before. Its undo puts it back in the bin, but undoing that undo is refused: “Something it changed was changed again since”, naming the folder. Nothing is lost (tried on SQLite).
- An approver's list, and a publish at a set time, say “moved elsewhere” to everybody: neither is worked out for one reader.

## Acceptance criteria

- [x] What was in the recycle bin before a change is there after its undo, with all below it, for pages and media, and the answer names it. (`tests/workspace-branch-as-one.test.ts`)
- [x] What the change made is in the recycle bin after its undo, for pages and media, and the answer names it. (The same file, and the pairs “make”, “copy” and “import, then bin what it is in”.)
- [x] What comes back is where it was among the others, whether it was moved in this release or taken out of the bin by 0.117.0. (The same file, and the pairs “sort” and “delete, then bin what it is in”.)
- [x] An undo that only moves things within the recycle bin is done at once. (The sequences “binned in both, apart, then undone” and “binned by itself in what is then deleted from the bin, then undone”.)
- [x] Something deleted from the recycle bin, undone, and that undone, is gone: media, pages and Library items. (`tests/undo-of-an-undo.test.ts`)
- [x] The blueprints' folders a change made are gone after its undo. One with something else in it stays, and is named.
- [x] A refusal never asks for a change to be reverted that is undone already. It says what of the item is different: who may see it, its name, its place, whether it is published, or its text. (`tests/cannot-be-reverted.test.ts`)
- [x] A change whose undo is published offers no *Undo*, and offers it again once that undo is undone, in the back office and from the command line, with a unit test of `mayUndo`. `tests/browser/change-undo.browser.ts` passes, run once at bcab7caaf with that file as `story-1119-browser` has it. That it is offered again, and can be pressed, is held by `tests/browser/undo-offered-again.browser.ts` and `tests/undo-of-an-undo.test.ts`.
- [x] A change undone on both sites, here by a published undo, is not named as still here. (`tests/change-undone-elsewhere.test.ts`, “undone there at once and still here”.)
- [x] `docs/changes.md` says one thing of the folders a change made.
- [x] A workspace that bins or deletes what another has moved since is asked one question, which says where the item went: “Offers was moved to Shop. Delete it anyway?” (approved 2027-01-01). Yes bins it from where it is now. No keeps it there, as Main has it, and the workspace's deletion goes. Somebody who may not open *Shop* reads “moved elsewhere”. For pages, media and Library items, by `crombolo workspace publish`, in the back office and by the MCP tool. (`tests/deleted-after-a-move.test.ts`)
- [x] What was accepted before the item was moved, or for another place, is asked again. (The same file.)
- [x] A Library folder moved or renamed while its deletion waits goes, and the answer says what it is called and where it was moved to. One that something was put in since stays and is named. An item moved out of it is asked about. (`tests/library-folder-deleted.test.ts`)
- [x] Tested on SQLite and Postgres.

**Found by a random run before 0.118.0, 2027-01-01** (seed 254964226). A media folder deleted for good from before a file was made again with the last number, as media lists folders first and so the order looked right already. Another folder that came there before the revert was published then stood before it. `backInPlace` now compares by number. Kept as a sequence marked `(1302)`.

**Mended 2027-01-02, found by the last random run before 0.118.0** (`pages` seed 625020300). A page was moved to the recycle bin, what it was in deleted for good and that reverted, and the page restored there: it went last, not back in its place. The bin keeps what it was in by its row, which the revert makes anew. `restoreOf` (`restore-of.ts`) now takes a place named for it to be the one it was in where the change that deleted it has that key, so its number in the order, and who might see it there, come back too. The bin still says that its old place is gone, and a place has to be chosen. 0.117.2 puts every item it restores last. Kept as *binned, what it was in deleted for good and that undone, and restored*.

**Mended 2027-01-02, found by the same run on Postgres** (`media` seed 626020509), and never released. Something was moved to the recycle bin, restored, had something put in it, and was moved there again. Reverting the first deletion was taken, as the item was in the bin as that change had left it, and it brought back what was put in it since: a file was served again though it had been deleted. `putBackSince` (`later-runs.ts`) now says no where the bin holds something below the item, at any depth, that the change did not put there, so the later deletion is in the way, as it was in 0.117.2. Kept as *binned, restored, filled and binned again, and the first undone*, and in `tests/undo-in-the-bin.test.ts`, which requests the file.
