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

- [ ] A type with no file can be changed and deleted in a workspace, and the publish does the same to Main.
- [ ] Nothing has to be accepted for a type with no content.
- [ ] A site with `?` or `#` in a component's folder publishes types.
- [ ] A folder where a file should go is a refusal that names it, never a 500.
- [ ] No new `crombolo` command and no operation added.
- [ ] Release notes.
