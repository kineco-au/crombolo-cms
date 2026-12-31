# 1302 — An undo made in a workspace leaves the bin, what the change made and the order as they were

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who undoes a change, I want the site to be as it was before that change, so that nothing comes out of the recycle bin, stays behind or moves without anybody saying so.

## Context

Found 2027-01-01 as the tests of undoing were brought to `1119`, where every undo is a change to publish. All were run on SQLite. The tests of the first three passed when Main was put back at once.

| Done in a workspace, published, and undone | After the undo | It should be |
|---|---|---|
| An item that was in the recycle bin taken out into a page, which is then binned | The item and all below it are out of the bin, in that page, as drafts | In the bin, at the top |
| A page made in another, which is then binned | The made page is in the other, as a draft | In the recycle bin |
| An item binned, with one below it taken out | The one below is last in it | Where it was among the others |
| A media item in the recycle bin deleted for good (undone at once), and that undone in its turn | Refused: “Nothing it changed is left to undo.” | Gone again |
| A Library folder and an item brought by an import | The item is in the bin by itself, and the folder stays | The folder in the bin with the item in it |

The answer says nothing of the first two. They are the same for pages and media.

The first can't be done by this release alone: a workspace may not take out what is in Main's bin (`1150`). A workspace that 0.117.0 left can hold it.

Decided:

- An undo takes the folder that an import made, where nothing else is in it by then. Where something else is, the folder stays and the answer names it. `1273` lets a workspace's change bin a folder.
- An undo of an undo brings back what the first change made, the recycle bin included.

## What to build

1. What an undo brings back is decided as a function of what was read, in its own file with a table of cases. What was in the recycle bin before the change is in it after its undo, and so is what the change made. The answer names both.
2. The order among the others is as before the change.
3. An undo of an undo that put something back in the bin deletes it again.
4. An undo of an import takes the folder it made, as decided. `1293` may do this already: the two Library pairs are run again with it first. `docs/changes.md` says that one thing.
5. Where a later change stands in the way that is undone already, the refusal says so and names its undo, in place of asking for it to be reverted. Provisional: “Nothing to undo: “Work 64” changed “First” after this, and “Undo Work 64” has undone that already.”
6. A change whose undo is published offers no *Undo*, in the back office and in what `crombolo changes` lists as undoable. Found by `tests/browser/change-undo.browser.ts`: the change's page says “Undone by Undo Hours …” and still offers *Undo*, which answers only “Changed again since”. `mayUndo` (`packages/server/src/changes-api.ts`) asks what somebody may do, and not whether an undo stands.
7. An undo takes the blueprints' folders the change made, as it takes Library folders (`1293`). They have no recycle bin, so the undo's workspace holds their deletion. Today they stay (`foldersTaken` in `library-folder-change.ts` passes over them), and an import of nothing but such folders answers “Nothing it changed is left to undo.”

**Commands.** None is added: `crombolo revert` goes through the same route. **Operations.** None is added. The pairs and sequences of `938` hold an undo to these rules.

## Acceptance criteria

- [ ] What was in the recycle bin before a change is there after its undo, with all below it, for pages and media, and the answer names it.
- [ ] What the change made is in the recycle bin after its undo, for pages and media, and the answer names it.
- [ ] What comes back is where it was among the others, whether it was moved out in this release or taken out of the bin by 0.117.0.
- [ ] Something deleted from the recycle bin, undone, and that undone, is gone. The doc says whether it was so before `1119`.
- [ ] The two Library pairs, “import, then undo” in Main and “import, then make what it is in” in a workspace, find the folder in the bin with its item. A folder with something else in it stays, and is named.
- [ ] A refusal never asks for a change to be reverted that is undone already.
- [ ] A change whose undo is published offers no *Undo*, and offers it again once that undo is undone, in the back office and from the command line, with a unit test of `mayUndo`. `tests/browser/change-undo.browser.ts` passes.
- [ ] The blueprints' folders a change made are gone after its undo. One with something else in it stays, and is named.
- [ ] Tested on SQLite and Postgres.
