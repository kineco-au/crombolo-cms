# 1273 — A Library folder is deleted in one step where nothing in it is in use

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As an editor, I want to delete a Library folder with what is in it in one step where nothing uses any of it, and to be told what is in use where something is, so that clearing up the Library doesn't take a workspace for the items and then another go for the folder.

## Context

Decided by the maintainer, 2026-12-31. Asked whether a Library folder with items in it stays refused (A), they said: "A if the items are in use otherwise allow the delete".

**What `1119` does.** A folder with items in it is refused in Main, whether they are used or not: *This folder has items in it. Delete them first, in a workspace.* Its items are deleted in a workspace, which is published, and the empty folder is then deleted in Main.

**What stands in the way of one step,** read in the code of `story-1119` and not run:

1. **A folder is Main's.** No workspace makes, renames, moves or deletes one, and `workspace_pending` has no row for deleting one. An item in it is changed only in a workspace, so the two can't be one write.
2. **One route does hold it already.** A change taken from another site keeps the folders it binned with the workspace (`foldersBinned` in `stagedChanges`, story `1078`). Its publish bins the items, then the folders, puts each item back in the one it was in, records the folders in the same change, and asks for the right to delete them (`binFolders`, `folders-binned.ts`; `mergeRefusals`). With something else in it by then, the folder stays and is named.
3. **Restoring a folder** goes through a change with no workspace too (`1151`), so what an undo would need to put one back in a change exists for a folder still in the bin.

**What "in use" can be read from today**

- **Used by** for a Library item (`ReferenceRepository.referencedBy`) reads the values that name its key: pages, media and Library items, with the blocks inside them. In Main it reads each item's current values. In a workspace it reads what that workspace holds over Main. What another workspace holds is not read from either.
- **For a whole branch** `referencedDescendants` answers the items below one that something outside the branch uses, at any depth. One used only by another item in the same folder doesn't count.

**The rule for a folder:** in use is what *Used by* shows, but for what is in the recycle bin (`1354`, decided 2027-01-01 once this was built), at any depth below it: Main's values in Main, a workspace's over Main's in a workspace, and never what another workspace holds. What is used only by others in the same folder is not in use.

**What the maintainer was told:** the folder is stricter than its items. Deleting a single item that is in use is allowed: the dialog lists what uses it and goes ahead, and `crombolo content delete` does the same. So someone who means to can delete the items first and then the folder.

**Media folders** are not touched. A workspace holds a media folder and what is in it as it holds any media item, so one is deleted in one step already, in use or not.

## Plan

- **Deleting a folder with items in it makes a change with no workspace** (`1148`), named *Delete <folder>*, which is published at once for whoever may publish it, as other one-step acts are, and otherwise waits. It holds a delete to the bin for each item, and the folders in the shape `foldersBinned` has. An empty folder is deleted in Main as it is now.
- **What is in use is asked twice,** of Main as the change is made and again in its publish's transaction: `folderInUse(items, uses)`, a pure function, answers which are and where. Items that use one another in the same folder don't count.
- **It is refused where any is,** at any depth, naming the first three items and what uses each. What the person may not open is counted and not named.
- **An item made or moved into the folder since** the change was made keeps the folder, which is named, as `binFolders` does.
- **An item in the folder that an open workspace has changed** is a conflict there as for any item Main deletes.
- **Its undo is a change to publish while the folder is still in the bin,** as a restore is: the folder comes out first and then its items. Once it has been deleted for good it has to be made again, which no change does, so it is undone in Main at once by an administrator, as `1119` leaves it. Decided, 2026-12-31.

## Acceptance criteria

- [x] A Library folder whose items, at any depth, are not used outside it is deleted in one step, from the back office, the Management API and `crombolo content delete library:/<folder>`: the folder and all in it are in the recycle bin as they were in the Library, and one change says so. (`tests/library-folder-deleted.test.ts`, “goes in one step with all in it, as one change, where nothing in it is in use”; `tests/workspace-operations-cli.test.ts`, “the Library’s folders are changed from a workspace, which every one shares”, in a site's folder and with `--profile`; `tests/browser/recycle-bin.browser.ts`, “a Library folder is deleted in one step, unless something uses an item in it”)
- [x] It is refused where any item in it is used by something in Main outside the folder, in one sentence that names the items and what uses them, and nothing is deleted. (`library-folder-deleted`, “is refused where one in it is in use, naming it and what uses it, and nothing goes”; the same browser test)
- [x] What the person may not open is counted in that sentence and not named. (`library-folder-deleted`, “what someone may not open is counted, and not named”, and the cases of “what is said of a folder in use”)
- [x] An item that starts to be used between the change being made and its publish refuses the publish in the same words. (`library-folder-deleted`, “a workflow that covers the Library has it wait, and one used since stops its publish”)
- [x] The folder is kept, and named, where something has been put in it since. (`library-folder-deleted`, “it is kept, and named, where something was put in it since”)
- [x] Undoing the change puts back the folder, those in it and every item, live where it was live: as a change to publish while the folder is in the recycle bin, and at once by an administrator after that. (`library-folder-deleted`, “is a change to publish while the folder is in the bin, and puts all of it back”, “puts back three folders deep, each in its own”, “puts back what was live, and names a newer draft, which is among the versions”, “is done at once by an administrator once it was deleted for good”)
- [x] Someone who may not delete the folder, or one of its items, is refused, and a workflow that covers the Library covers the change. (`library-folder-deleted`, “someone who may not delete in the Library is refused, and nothing is left of it”, “nor does it go for someone who may not delete all in it, or one item moved out of their reach since”, and “a workflow that covers the Library has it wait …”)
- [x] Deleting a single item in use, an empty folder and a media folder do as they did. (`tests/library-folder-in-use.test.ts`, “the one in use is deleted first”; `tests/library-folder-recycle-bin.test.ts`, “an empty folder, and one deleted for good since, come back too” and “a media folder does all this already”)
- [x] The operation is in the pairs and the sequences of `938` (`tests/support/operation-*.ts`), with a folder in use and one that isn't. (Not in use: every pair with *bin it* on a folder, `tests/operation-pairs-library-main.test.ts` and `-across`, and the kept sequences. In use, and not: `tests/library-folder-in-use.test.ts`, held to the rules of the pairs)
- [x] The refusal's sentence, the guides and the release note are approved by the maintainer. (The sentences and the release note, 2027-01-01. No guide says anything of deleting a Library folder)

**Words, approved by the maintainer, 2027-01-01,** as they are built:

- One item: *This folder can't be deleted, as "Opening hours" in it is used by "Contact us".*
- Several: *This folder can't be deleted, as items in it are in use: "Opening hours" by "Contact us" and 2 more, "Address" by "Footer".* The first three items are named, and the rest counted: *, and 2 more items*.
- What the reader may not open is counted and not named: *… "Opening hours" in it is used by an item you may not open.*

## Implementation

- **How the change holds the folder.** The plan gave it the shape `foldersBinned` has, in `stagedChanges`. A change with those asks its publisher for the right to apply another site's changes, which an editor has not. So it holds a `trash` row in `workspace_pending` for each item and each folder, as `1151` holds a `move` row for a
  folder it restores, and the publish hands the folders to the same `takeFolders` and `binFolders`.
- **`folderInUse`** (`packages/content/src/folder-in-use.ts`) makes the sentence from what is in use and what its reader may open, tried with a table of cases. `ReferenceRepository.referencedFromOutside` reads the uses many items at a time.
- **Asked again** as a finding of the publish's plan that can't be accepted, `folder-in-use`, which is made in its transaction.
- **Every folder with items in it that Main deletes goes this way,** a site under no workflow included. In a workspace it is refused.
- **The undo of any folder's deletion** is a change to publish while the folder is in the bin, an empty one's too: `cannotHold` (`change-undo.ts`) asks where the folder is. Before, it was done in Main at once. So, as with any undo that waits, a draft an item had that was newer than what was live isn't put back: the answer names it in `notBack`, and it is kept among the item's versions.
- **A waiting deletion sent to another site** names its folders in `foldersBinned` of its bundle.
- **The pairs:** `bin` in `tests/support/operations.ts` said already that a folder goes with all in it, and its pairs and sequences now go through the change. The folder in use is in a file of its own, `tests/library-folder-in-use.test.ts`, held to the same rules: another item in the tree every pair starts from
  would change what each kept seed does. A deletion that waits for a workflow is neither refused nor done, which the pairs have no word for, and is in `tests/library-folder-deleted.test.ts`.
- **The random sequences know the refusal** of a second deletion while a change that deletes the folder waits. A revert of an import that made the folder is such a change too (seed 254961265, 2027-01-01).

**The first test,** before the change: both cases were refused with *This folder has items in it. Delete them first, in a workspace.*
