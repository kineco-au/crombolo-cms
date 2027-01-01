# 1323 — A workspace has one Delete, and no recycle bin

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1087, 1324

## Story

As an editor, I want to delete something in a workspace and take that back with Undo, so that I don't have to know of a second place where deleted things wait.

## Context

Asked for by the maintainer, 2027-01-01: "Perhaps we could simplify workspaces by not having a recycle bin there at all? If users can undo/redo a workspace operation they don't really need a separate bin?"

**In the code today,** by reading:

- A workspace has no bin of its own. Its *Recycle bin* shows Main's, and what the workspace binned until the publish. Nothing in it can be restored, deleted or emptied there.
- A workspace keeps two kinds of removal: `trash`, which the publish puts in Main's bin, and `delete`, which takes a live item away **for good** at the publish. Both conditions are written together about 50 times in 26 files.
- What the workspace itself made is gone at once when it is deleted there, as nobody else ever had it.

## Plan

1. **One *Delete* in a workspace.** The item, with what is below it, leaves the tree. It is listed under *Changes* as deleted.
2. **The publish puts it in Main's recycle bin,** whole, where it is restored or goes by itself after the site's days. No publish deletes for good.
3. **No *Recycle bin* in a workspace's trees.** Main's is in Main.
4. **Undo brings it back as it was in the workspace,** its edits with it (`1324`).
5. **From the command line and the API** a deletion in a workspace is this one. `crombolo content delete --workspace` says that it goes to the recycle bin at the publish. A client that asks to delete for good in a workspace is answered as decided below.
6. **A workspace open at the upgrade:** a `delete` row it holds is read as this *Delete*, and its item goes to the bin at the publish. The upgrade notes say so.
7. **Before `1088`,** whose one module then has one kind of removal. `1087`'s list of the rows this takes away is its evidence.

Types, data types and code files are not in the bin today and don't change: a deletion of one is a change, and its undo brings it back.

## To decide

1. A client that asks for a deletion for good in a workspace: take it as *Delete* and say so in the answer (recommended, as nothing breaks), or refuse it.

## Acceptance criteria

- [ ] In a workspace, Content, Media and the Library have no *Recycle bin*, and one *Delete*.
- [ ] Published, what was deleted is in Main's bin with what was below it, for pages, media and Library items. Nothing is deleted for good by a publish.
- [ ] What the workspace made and deleted is gone, and was never in a bin.
- [ ] A deletion undone in the workspace brings the item and what was below it back with the workspace's edits, moves and order.
- [ ] A workspace of 0.118.0 with each of the two old kinds publishes as above, shown by a test.
- [ ] One kind of removal is written and read: a test fails for a new reader of the old one.
- [ ] The `crombolo` commands that delete do this with `--workspace`, here and on a hosted site. No new command.
- [ ] The pairs and sequences of `938` have one removal in a workspace, and pass on both databases.
- [ ] `docs/places.md`, `docs/workspaces.md`, the guides and the release notes say it, in words approved by the maintainer. The screens are on a board approved first.
