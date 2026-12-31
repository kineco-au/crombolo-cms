# 1293 — An import brings the folders that hold nothing

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who moves a site's content by a file, I want the folders with nothing in them to arrive too, so that the Library on the other site is laid out as it was on the first.

## Context

An import written straight to Main made every folder its file had. One staged as a change made only the folders that something it brought goes in, and named the others by their keys. From 0.118.0 every import is staged (`1119`) but for a new site's first content, so every import would have left them out. On 0.117.1 an import straight to Main made them, and one into a workspace did not.

## Plan

1. The failing test of `tests/content-files-hold-all.test.ts` first, then one for blueprints' folders.
2. The change lists the folders it brings that the site lacks, in the file's order, each after the one it is in.
3. The publish makes them, the undo puts them in the recycle bin, and the workspace names those that nothing goes in.
4. A change passes them on to another site.

**One rule for folders with nothing in them,** with `1078` and `1279`: a folder that a change **makes** is made on the site that takes it (this story). One it puts in the bin, or takes out, follows there (`1078`). One **restored** that the other site had deleted for good arrives whole where something is in it (`1279`); with nothing in it, it is not made and is named, and `1078` decides whether it should be. A deletion for good, emptying the bin and the timed clean-up are each site's own.

**Commands.** None is added: `crombolo site import`, `site apply` and `site deploy` bring them, and `crombolo workspace pull --from` takes them from another site. **Operations.** None is added. An import in the pairs and sequences of `938` has folders with something in them, and what undoing it does to those is as it was.

## Acceptance criteria

- [x] An import makes each folder of the Library and of blueprints that its file has and the site lacks, those with nothing in them too, in the file's order. (`import-empty-folders`, `blueprint-folders`, `content-files-hold-all`)
- [x] The workspace names the folders that will hold nothing. (`import-empty-folders`)
- [x] Undoing the change puts those of the Library in the recycle bin, and undoing that brings them back. One with something put in it since stays, and is named. (`import-empty-folders`)
- [x] One in the recycle bin here stays there, and is named. (`import-empty-folders`)
- [x] Another site that takes the change makes them. (`import-empty-folders`)
- [ ] `docs/changes.md` and `docs/bundles.md` say it, and 1078's doc which story does what. The two docs do; 1078's and 1279's docs are given their line when `land-118` is next merged.

## Implementation

**What failed first:** the order of folders in `tests/content-files-hold-all.test.ts`, where a site applied to an empty one had none of its folders.

- **Staged:** `foldersMade` in the change and its bundle (`stageFoldersMade` and `foldersInOrder` in `packages/server/src/change-folders.ts`). Folders that something goes in are in it too, so the order among them is the file's.
- **Published:** `makeFolders` (`packages/content/src/workspace-merge-run.ts`) makes those Main still lacks before anything is filed. Making one asks for the right to create in the folder it goes in.
- **Undone:** the undo bins the folders the change made, outermost first, as it does the items. It said before that they stay, as folders were changed in Main only.
- **Blueprints' folders stay at an undo,** as they did when `crombolo revert` undid a change: they have no recycle bin. Only the undo of an import's run took them away. `1302` takes them away where nothing else is in them.
- **One in the recycle bin here** is left out as the change is staged, and named with it. An import with nothing else to bring makes no change.
