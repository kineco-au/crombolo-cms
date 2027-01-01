# 1354 — What is in the recycle bin doesn't keep a Library folder from being deleted

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1273

## Story

As an editor, I want a Library folder to go where only something in the recycle bin uses what is in it, so that I don't have to delete that for good, or change it, before I can tidy the Library.

## Context

`1273` refuses to delete a Library folder while something outside it uses an item in it, and "in use" is what *Used by* shows. *Used by* shows what is in the recycle bin too. So a page that was deleted still held the folder, and the refusal named a page that is no longer in the tree. Found in the browser test of `1273`.

Decided by the maintainer, 2027-01-01: something in the recycle bin that uses an item doesn't count as a use when a Library folder is deleted.

## Plan

- **What is in Main's recycle bin is left out of "in use",** a page, a media item and a Library item alike, by itself or with what it was in: in the check as the change is made, and in the one its publish asks again.
- **In a workspace, one that the workspace deletes is left out too.** The publish asks as the change has things, and a change that was made a workspace can delete what used the folder.
- **What is out of the bin still holds the folder,** live or a draft.
- ***Used by* shows what it did,** with what is in the bin.
- **Deleting for good from the recycle bin** asks nothing of what uses a thing, and is left so.

**What follows:** a page restored later, without the folder, lacks what it used, as it does today where a single item was deleted. One restored between the change being made and its publish holds the folder again, in the words `1273` has.

No new words.

## Acceptance criteria

- [x] A folder is deleted where a page, a media item and a Library item that use what is in it are all in the recycle bin. (`library-folder-deleted`, “a page, a media item and a Library item, each of which holds it until it is there”)
- [x] One of them out of the bin, live or a draft, holds it. (the same, and “one in the bin is not counted beside a draft out of it, which holds it”)
- [x] *Used by* of an item still shows what is in the bin. (the first of these)
- [x] One restored between the change being made and its publish refuses the publish in the same words. (“one restored before the publish stops it, and one binned or deleted by the change doesn’t”)
- [x] One that the change itself deletes doesn't hold the folder. (the same)
- [x] The folder after each thing done to what uses it, in `tests/library-folder-in-use.test.ts`, held to the rules of the pairs of `938`. No operation is added. (“what used it is deleted”, “… with the folder it is in”, “… and restored”)
- [x] On SQLite and Postgres. (The two folder files on both, and the pairs that bin on SQLite)
- [x] The release note of `1273` says so.

## Implementation

- **`ReferenceRepository.referencedFromOutside`**, which only the folder asks, leaves out what is in the recycle bin. Main's place is read from the item's path (`placeInMain`), a workspace's from `placesIn(…).standing`: one the workspace moved into what Main has deleted since stays where Main has it, and holds the folder. `referencedBy`, which *Used by* asks, is as it was.
- **The check is one,** so the one before the change, the one in its publish and `crombolo content delete` all follow it.
- **The sentence** is made from what is in use, as before, so its table of cases is the same.
- **The pairs** say nothing of use: each thing done to what uses an item is in `tests/library-folder-in-use.test.ts`.

**The first tests,** before the change: a folder whose one user was in the recycle bin was refused, naming it, or counting it beside one that wasn't: *… is used by "Contact" and 1 more* where only "Footer" was out of the bin.
