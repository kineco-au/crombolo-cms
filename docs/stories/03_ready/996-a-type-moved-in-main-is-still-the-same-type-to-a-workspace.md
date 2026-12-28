# 996 — A type moved in Main is still the same type to a workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As someone changing types in a workspace, I want my work to stand when somebody tidies the types in Main, so that a move doesn’t lose it or stop it.

## Context

Reported by people who host Crombolo, 2026-12-28, on 0.116.0 with SQLite, schema files and `mainWorkspaceOnly: true`, each reproduced by them on a new site. Not yet reproduced here.

Moving a type or a data type in its tree moves its file, and Main takes that at once (`906`). An open workspace holds its files by path, so it still knows the old one (`packages/server/src/workspace-schema.ts`).

1. **A type deleted in the workspace stays:** delete Alpha in W, move Alpha into a folder in Main, publish W. The answer is 200 with `nothingToDo: true`, `type-retired` is never asked, Alpha is still there and W is closed. A media type is the same. Moved before W is opened, it goes as it should.
2. **A new type can’t be published:** W makes a page type with a field of data type D, and Main moves D. Publishing is refused with 409, as W’s file *imports ../data-types/Folder/mine.type.ts, which this site does not have*. Seen too with a data type copied in a workspace.
3. **A changed type conflicts:** W renames Beta, Main moves Beta, and publishing is refused as changed in both. A page moved in Main and edited in a workspace isn’t a conflict. One tidy-up stops everybody’s open work on the types moved.

Renaming a folder that has types in it should be the same, by reading only.

**Found while `998` was built, 2026-12-29:** a type moved to another folder in the workspace, while its fields were changed in Main, stops the publish with a conflict on its file. Answered with the workspace's side, Main's change to the fields is gone.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A type is known by its key: where Main has put its file since changes neither what a workspace deletes, nor what it changes, nor what it uses.
- [ ] The three cases, for page, media, member and block types and data types, moved singly and by moving or renaming a folder, before and after the workspace is opened.
- [ ] A type moved in Main and changed in a workspace is published where Main has it, with the workspace’s change.
- [ ] The same when a workspace is updated from Main, sent for approval, scheduled, in a release, staged on another site, and undone.
- [ ] A publish that finds something the workspace changed gone from where it was says so. It never answers that there is nothing to do and closes the workspace.
- [ ] A type moved on one side and changed on the other is both, with nothing asked, whichever side moved it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
