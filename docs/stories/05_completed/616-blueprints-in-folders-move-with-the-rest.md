# 616 — Blueprints in folders move with the rest

**Epic:** K — Moving content · **Priority:** must · **Size:** M
**Depends on:** 283, 392

## Story

As someone who keeps blueprints in folders, I want them exported, changed in a workspace and sent
to another site as any other blueprint is, so that a copy of my site has all of them and none is
left out without a word.

## Context

Found on 2026-12-16 by trying each on SQLite, on 0.101.1's code:

1. **A whole-site export leaves out every blueprint in a folder, and does not say so.** `exportSite`
   starts from the top of each tree in `SITE_TREES`, which has `DocumentBlueprint` and not its
   folder type (`DocumentBlueprintContainer`), so nothing walks into a folder. Story 283 fixed the
   same loss for the Library.
2. **`crombolo site export --subtree … --with-blueprints` adds nothing.** The export looks for
   blueprints beneath the pages chosen. They are in a tree of their own, so there are never any.
3. **In a workspace, a blueprint cannot be made in a folder:** 400, "The parent could not be
   found." `DocumentRepository.#create` asks whether the workspace sees the parent, and a folder is
   neither a blueprint nor the workspace's own.
4. **A change carries no blueprint folders.** A blueprint whose folder the other site lacks has
   nowhere to go there, and what it says names the folder by its key alone.

## Decisions (2026-12-16)

| Question | Decision |
|---|---|
| Where a change's folder is made | At the merge. Until then the blueprint is at the top level of the workspace, and discarding the workspace leaves nothing in Shared |
| Sites that cannot read a blueprint folder | The bundle format stays 10. A bundle with no blueprint folder is read by older sites as before; one with a folder is refused by them before anything is written, naming its kind |

As for Library folders (283), an import or a merge makes the folders that are missing and leaves
those already here as they are, renamed or moved or not.

## Acceptance criteria

- [x] A whole-site export carries every blueprint, with the folders above it, and applying it makes
      the folders first, keeping their keys. A second import makes none.
- [x] `--with-blueprints` carries the blueprints of the types its pages use, with their folders, and
      the command's docs say so.
- [x] Reverting an import removes the folders it made, but not one something else is now in.
- [x] A blueprint can be made in a folder from a workspace, and is in it after the merge.
- [x] A change names the folders above its blueprints. Staged on a site that lacks them, the
      blueprint is at the top level of the workspace, and the merge makes the folders and puts it
      there. A merge that fails makes none, and discarding the workspace leaves none.
- [x] A site bundle staged as a change brings its blueprint folders the same way.
- [x] A change from before this is staged as it was.
- [x] Library items in folders are checked for 3 and 4, and dealt with the same way if they fail.
- [x] Tests run on SQLite and Postgres.

**No new command:** exporting, staging and merging have theirs, and `--with-blueprints` is there.

## Built (2026-12-16)

- **Bundles:** the kind `blueprint-folder` beside `element-folder`, both described by `BUNDLE_FOLDERS`
  (`packages/transfer/src/model.ts`). `exportBundle` finds the blueprints of the pages' types itself,
  and carries the folders above each. A blueprint never raises `name-collision`.
- **Revert:** blueprints have no recycle bin, so the ones an import made are deleted, and then its
  folders that are empty.
- **Workspaces:** a blueprint or Library item can be made in, or moved to, a folder of Shared's.
- **Changes:** `ChangeBundle.folders` names the folders above each item. Where the site lacks one, the
  item is staged at the top level with what it needs noted in `workspace.staged_changes` (`filed`),
  and `fileInFolders` (`workspace-merge-run.ts`) makes the folders in the merge's transaction. One
  moved since it was staged stays where it was put. No migration.
- **Library items** failed 3 and 4 in the same way, and have the same fix.
- **A change from before 0.102.0** names no folders: on a site without them its item is a conflict,
  as it was.
- **Found, not fixed:** a whole-site replace calls the recycle bin for a blueprint the file does not
  carry, which does nothing, and reports it as recycled. Read in the code (`site-replace.ts`), not
  tried.
- **Tests:** `tests/blueprint-folders.test.ts`.
