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

- [x] A test shows each fault first, committed failing.
- [x] A type is known by its key: where Main has put its file since changes neither what a workspace deletes, nor what it changes, nor what it uses.
- [x] The three cases, for page, media, member and block types and data types, moved singly and by moving or renaming a folder, before and after the workspace is opened.
- [x] A type moved in Main and changed in a workspace is published where Main has it, with the workspace’s change.
- [x] The same when a workspace is updated from Main, sent for approval, scheduled, in a release, staged on another site, and undone.
- [x] A publish that finds something the workspace changed gone from where it was says so. It never answers that there is nothing to do and closes the workspace.
- [x] A type moved on one side and changed on the other is both, with nothing asked, whichever side moved it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/types-moved-in-main.test.ts`, committed failing: 52 of 118 failed on SQLite. All three cases held, singly and by moving or renaming a folder, as did the one found while `998` was built. A type moved before the workspace is opened, or opened and not yet changed, was right already. A type renamed on either side, *Update from Main*, a scheduled, approved or released workspace and one staged on another site failed the same way.
- **One place** (`packages/server/src/workspace-places.ts`, on `definition-identity.ts`) puts each of a workspace’s files where Main has that type, by its key. The plan, the update, the publish, conflicts and what is scheduled ask it, and none compares paths itself. It writes nothing, so a rehearsal can use it.
- **The workspace’s list** is put right only when it is written anyway. What was approved, scheduled, marked or answered is restamped, as `member-group-names.ts` did, since it is nobody’s change (`workspace-remembered.ts`).
- **Moved on both sides:** the workspace’s place and name stand, and the publish shows them.
- **Deleted there and changed in Main, or the other way,** is still asked. Deleted on both sides is said (`gone-from-main`).
- **Member types** are Main’s alone and in no workspace, so what is tested of them is a workspace’s file that names one Main moved.
- **The pairs of operations** still answer one question with the workspace’s file. Their *move* moves a field to another group, and the pairs that ask remove or rename that same field in Main: `998`’s criterion that what both changed differently is a conflict. They now fail if a file is asked about where no field was changed in both.
- **A scheduled workspace** (`789`): Main’s move of a type it only changes isn’t in its way any more, as `789` asks about what would stop the publish. A move of one it moves too is asked about, which `tests/writers-to-main.test.ts` now tries. A change to a type that Main had moved was missed, and is asked about.
- **Runs.** On SQLite, the story’s own tests (118), the pairs of types and 125 files round them. With `975` after it: all the pairs and sequences of operations (3,049), and on Postgres its own tests and the pairs of types.
- **A member type moved in Main** is followed though a workspace’s list of files holds its old place: `1025` keeps member types in that list, so a file there counts only where it has text (`workspace-places.ts`).
