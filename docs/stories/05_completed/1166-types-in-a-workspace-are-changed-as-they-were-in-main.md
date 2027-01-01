# 1166 — Types and files in a workspace are changed as they were in Main

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want everything I could do to a type or a file in Main to work in a workspace, so that nothing is lost now that Main is read only.

## Context

Found 2026-12-31 while building `1126`, each confirmed on SQLite. Since `1114` the back office changes types and files only in a workspace.

1. **A type an earlier release left with no file** can be read in a workspace, but not changed or deleted there: 404. In Main it could be.
2. **A field given another data type on a type no page uses** has to be accepted at the publish, *No pages. Accept…*. A direct save takes it as a small change. `packages/schema/src/check.ts` doesn't ask whether there is content; `schema-classify.ts` does.
3. **A template in a folder with `?` in its name** stops every publish that changes types: *Cannot find module*.
4. **A folder that stands where a type's file should go** gives a 500, in Main and as a workspace is planned or published (`packages/server/src/workspace-schema.ts`).
5. **A stylesheet made in a folder that isn't there** is made in a workspace, folder and all, and is a 404 in Main.

## Plan

A test first for each, on both databases where the database is met.

1. A type with no file is changed in a workspace as one that gets its file there, and deleted as one that has none.
2. The check asks for content first, as the save does.
3. The path is escaped where the module is loaded. Look for the others that load a site's file by its path.
4. Refused with a reason that names the folder.
5. Left as it is: making the folder is what the back office does for a type. Say so in `docs/workspaces.md`.

## Acceptance criteria

- [x] A type with no file can be changed and deleted in a workspace, and the publish does the same to Main.
- [x] Nothing has to be accepted for a type with no content: `tests/types-in-a-workspace.test.ts`, *a type or a field renamed or removed there* and *a field given another data type there*.
- [x] A site with `?` or `#` in a component's folder publishes types.
- [x] A folder where a file should go is a refusal that names it, never a 500.
- [x] No new `crombolo` command and no operation added.
- [x] Release notes.

## Implementation

**What failed first** (`tests/types-in-a-workspace.test.ts`): each of the five cases as the context has it, but the last, which is left as it is. `#` and `%` in a folder's name never failed. One more was found: a publish of any other type took a type with no file from Main, or was refused where pages were made of it. On a site that keeps no files, no type could be saved in a workspace while there was one.

1. **A type with no file** is told by its alias, which no file can have (`unfiledTypes`). A sync for a workspace or a publish is given those types, and leaves them (`SyncOptions.unfiled`). A sync at a start or by `crombolo types sync` is as it was. A deletion in a workspace is noted in the workspace's list of files, by the type's key, so it is shown, taken back and published as any other. Once published it can't be undone: there is no file to put back, and the undo says so. A direct deletion in Main was never recorded as a change at all.
2. **Nothing to lose:** `madeOfType` counts what is made of the type and of those composed of it, in the bin and in blocks too. Where there is nothing, a change of a field that is `breaking` counts as `additive` and isn't asked about (`withLosses`), and `runCheck` doesn't call it breaking. Renaming or removing a type or a field, and what that does to the type's template, asks nothing there either. The decision's tests failed first at each rename and removal, which asked by name; the check of the files already had nothing to settle.
   **Decided by the maintainer, 2026-12-31:** nothing has to be accepted for a type with no content, a rename or removal of the type or of a field included. A template or component still using the old name breaks with no warning at the publish. This narrows `382`, which asked for a name to be accepted for the code that may use it.
3. **`?` can't be escaped:** Bun finds no module whose path has a `?`, by its path, by a file URL or percent-encoded. So a file that Main has already is passed over at a publish that doesn't write it, and is named by the check and by a publish that does. The other places that load a site's file by its path load `#` and `%` as they are, and no change to them would load a `?`.
4. **A folder in the way** is refused before anything is written: 400 in Main, and a reason at the plan and the publish of a workspace.
5. **A stylesheet in a folder that isn't there** is said in `docs/workspaces.md`. Looked at again on 2027-01-01, once `1119` had every file made in a workspace, and left as decided: it is the one way to make a new folder with its first file there.

No operation is added, so the sequences of `938` have nothing new to do.
