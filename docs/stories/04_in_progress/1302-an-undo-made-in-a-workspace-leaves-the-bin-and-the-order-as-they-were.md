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
- **6** loses nothing. It may become a story of its own.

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
6. Where a later change stands in the way that is undone already, the refusal says so and names its undo, in place of asking for it to be reverted. Provisional: “Nothing to undo: “Work 64” changed “First” after this, and “Undo Work 64” has undone that already.”
7. A change whose undo is published offers no *Undo*, in the back office and in what `crombolo changes` lists as undoable. Its page says “Undone by Undo Hours …” and still offers *Undo*, which answers only “Changed again since”. `mayUndo` (`packages/server/src/changes-api.ts`) asks what somebody may do, and not whether an undo stands. The same is missed where changes are brought from another site: one undone there, and undone here by a published undo, is still named “still here”, with *crombolo revert* to undo it (`changesLacked` in `packages/cli/src/support/bring-changes.ts`).
8. `docs/changes.md` says one thing of folders: an undo takes those the change made. It also says today that an undo in a workspace leaves them.
9. What an undo sends to another site accounts for a draft that was beside what is live.

**Commands.** None is added: `crombolo revert` goes through the same route. **Operations.** None is added. The pairs and sequences of `938` hold an undo to these rules.

## Acceptance criteria

- [ ] What was in the recycle bin before a change is there after its undo, with all below it, for pages and media, and the answer names it. (`tests/workspace-branch-as-one.test.ts`)
- [ ] What the change made is in the recycle bin after its undo, for pages and media, and the answer names it. (The same file, and the pairs “make”, “copy” and “import, then bin what it is in”.)
- [ ] What comes back is where it was among the others, whether it was moved in this release or taken out of the bin by 0.117.0. (The same file, and the pairs “sort” and “delete, then bin what it is in”.)
- [ ] An undo that only moves things within the recycle bin is done at once. (The sequences “binned in both, apart, then undone” and “binned by itself in what is then deleted from the bin, then undone”.)
- [ ] Something deleted from the recycle bin, undone, and that undone, is gone: media, pages and Library items. (`tests/undo-of-an-undo.test.ts`)
- [ ] The blueprints' folders a change made are gone after its undo. One with something else in it stays, and is named.
- [ ] A refusal never asks for a change to be reverted that is undone already.
- [ ] A change whose undo is published offers no *Undo*, and offers it again once that undo is undone, in the back office and from the command line, with a unit test of `mayUndo`. `tests/browser/change-undo.browser.ts` passes.
- [ ] A change undone on both sites, here by a published undo, is not named as still here. (`tests/change-undone-elsewhere.test.ts`, “undone there at once and still here”.)
- [ ] `docs/changes.md` says one thing of the folders a change made.
- [ ] Tested on SQLite and Postgres.
- [ ] A second site that took a deletion takes its undo with no conflict, where the page had a draft beside it. (The two sequences “with a newer draft” deleted “and that undone”.)
