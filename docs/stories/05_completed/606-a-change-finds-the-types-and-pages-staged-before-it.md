# 606 — A change finds the types and pages staged before it

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** 403, 421, 430

## Story

As someone staging several changes into one workspace, I want each to find what the ones before
it brought, so that changes that work one after another on the site they came from can be taken
together.

## Context

Found on 0.101.0 staging an imported site: its definitions first, then its changes in order.

1. **A block's type that is only staged is said to be missing.** `lackingIn` looks for a block's
   element type by key among the type rows. A type only staged there has a row with a key of its
   own until the merge, so the change is refused with `"…" needs a block's element type (…),
   which this site does not have`. A page's own type is found by its alias, so only blocks are
   affected. It is not seen when the change carries any type file, because the check is skipped.
   The staged type file names the key the merge keeps.
2. **A page put back under a parent still waits for one.** Deleting a page only the workspace
   holds moves its children to the top, marked `orphaned`. The merge then refuses: "Its parent
   was deleted in Shared: move … somewhere in the workspace first". Moving it does not take the
   mark away, so the merge is refused whatever the editor does, as it is when a later change
   restores the parent and puts the children back under it.

Reproduced on 2026-12-16 with two sites, which showed more:

3. **The changes name only the branch's top page.** A section with a child is made, binned and
   restored: the second and third changes list the section and never the child. So no later
   change moves the child back, and clearing its mark when it is moved is not enough.
4. **An editor meets it too.** Deleting a section made in a workspace is meant to take its branch
   (`#removeInWorkspace`), but `deleteNodeRows` calls `keepWorkspacePages`, which is for a page
   *Shared* deletes. The children go to the top of the tree and the merge says their parent was
   deleted in Shared.
5. **Blocks go unchecked when a change carries any type file** (`carriesTypes` in `lackingIn`), so
   a block of a type nobody has is staged without a word.

## Decisions (2026-12-16)

| Question | Decision |
|---|---|
| A staged change deletes a page only the workspace has | It is kept until the merge, its pages still beneath it, marked as deleted. A later change that restores it takes the mark off; otherwise the merge puts the branch in the recycle bin |
| An editor deletes one in a workspace | It goes at once, with every page beneath it, and the confirmation says how many |
| A block of a type found nowhere, in a change carrying types | Refused before anything is staged, naming the page and the type |
| Release | 0.101.1, with 607. No migration |

## Plan

1. **Block types** (`lackingIn`, `change-transfer.ts`): the types here are known by `origin_key`
   where a row has one, as `ContentTypeRepository` reads them. The types a change brings are known
   by the `key` in their file, else the key sync derives from the alias. `carriesTypes` goes, and
   every block is checked against both.
2. **A staged delete** (`stagePage`): a page whose node is the workspace's is recorded as a pending
   `trash`, not removed. `dropPending` on a restore looks the node up in the workspace first; today
   it looks only in Shared. A blueprint has no bin, so it is still removed.
3. **The merge** (`workspace-merge.ts`, `workspace-merge-run.ts`): a pending `trash` of a page the
   workspace made is not "no longer in Shared". The branch is written, never published, then moved
   to the recycle bin. Its findings and the verbs it asks for are a delete's.
4. **An editor's delete** (`deleteNodeRows`): `keepWorkspacePages` runs only when the page deleted
   is Shared's, and keeps other workspaces' pages as it does now. The back office's confirmation
   counts the pages beneath.
5. **A true orphan, moved:** `move` in a workspace drops the page's `orphaned` mark, to the top
   level included. The message stays, as it is then true.
6. **Docs:** `docs/changes.md` (what is refused, a delete staged), `docs/workspaces.md` (deleting a
   page made there, `orphaned`), release notes.

**To check while building:** what `GET workspaces/{key}/change` carries for a page made and deleted
in the workspace, that the tree marks it deleted and not new, and that its preview treats it as it
does a live page waiting to be deleted. The test "a change deleting a page an earlier staged change
made leaves the workspace without it" (story 421) expects a 404 and changes with decision 1.

**No new command:** staging, moving, deleting and merging have theirs.

**A patch is offered** by the session that reported this, for staged block types and for the mark
on a move (steps 1 and 5). It predates the decisions; its tests are worth taking.

## Acceptance criteria

- [x] A change with a page whose block is of a type only staged in the workspace is staged, and
      after the merge the type has the key the block names.
- [x] A block of a type neither the site, the workspace nor the change has is still refused,
      whether or not the change carries types of its own.
- [x] A section with a child, made, binned and restored by three changes staged into one workspace,
      merges as it stands on the site they came from, though only the first names the child.
- [x] Without the third change, the merge leaves both in the recycle bin, the child beneath the
      section, and neither is ever published.
- [x] An editor deleting a section made in the workspace removes the pages beneath it, is told how
      many first, and the merge has nothing to ask.
- [x] A page of another workspace beneath a page Shared deletes is still kept and marked.
- [x] A page marked `orphaned` that is moved in the workspace, by an editor or by a change, no
      longer stands in the way of the merge.
- [x] A page made by the first change, deleted by the second and brought back by a third that does
      name its children merges the same whichever of them the third stages first.
- [x] A child that a later change moves out from under a page waiting to be deleted survives the
      merge where it was moved to, and does not go to the recycle bin with the branch.
- [x] Tests cover each on SQLite and Postgres.

## As built (2026-12-16)

- **`binAtMerge`** (`documents.ts`) records the pending `trash` and unpublishes the branch in the
  workspace, as the bin leaves a branch. So the merge never publishes it, and a section brought
  back is a draft until a change publishes it, as where it came from.
- **A change's pages are staged parents first** (`parentsFirst`), as a page is published only
  beneath a published one.
- **A branch made and binned by one merge is left out of its change,** and out of an open
  workspace's: undoing the merge has nothing to bring back, and no other site needs it.
- **A page taken out of the bin to another parent** is moved here without a conflict where the
  workspace made it: it never stood in this site's bin.
- **The confirmation** is the fork's, which asks the new hook `trashNote`; `trash-note.js` answers
  from `GET workspaces/{key}/beneath/{page}`.
- **The back office could not delete such a page at all:** looking an item up by its key answered
  only Shared's pages, so the confirmation never opened. Pages, media and Library items made in a
  workspace are now found there, and so are the pages above them.
- **Tests:** `tests/change-transfer.test.ts` ("story 606"), `tests/workspaces.test.ts`,
  `tests/trash-note.test.ts`, `tests/browser/workspaces.browser.ts`.
