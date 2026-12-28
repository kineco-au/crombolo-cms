# 1004 — A renamed folder of member types keeps them

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who tidies member types into folders, I want a folder’s new name to change nothing else, so that nobody is stopped from publishing and no type goes.

## Context

Reported by people who host Crombolo, 2026-12-28, on 0.116.0 with SQLite, schema files, `mainWorkspaceOnly: true` and file watching off, reproduced by them on a new site. Not yet reproduced here.

1. In Main: `POST /member-type/folder` "Folder", `POST /member-type` "Foldered", `PUT /member-type/{id}/move` into the folder, `PUT /member-type/folder/{id}` with the name "Folder two".
2. Make any page type in a workspace and publish it: 200.
3. `GET /member-type/{id}` straight after answers 404, and about 200 ms later 200 again. So does every later publish that changes a type. Meanwhile making a member of it answers 400, *has been deleted, so nothing new can be made of it*.

**With a member of that type the publish is refused,** 409, *member type "md" was removed from schema/ but 1 member(s) of it exist; restore the file, or retire it deliberately with --force-retire-types*. The file is there, in `schema/member-types/Folder two/`. From then on nobody can publish a change to any type, and the message suggests
retiring one nobody touched.

- The same where the folder was renamed while empty and the type moved in after. Moving the type out to the top cures it.
- Fine: a folder never renamed, a folder moved under another, and page, media and data types in a renamed folder.

The cause isn’t found. The rename goes through `createFolderPort` and `rewriteAll` (`packages/server/src/adapters/content.ts`), and a publish reads Main’s definitions in `sharedDefinitions` (`workspace-schema.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After a folder of any kind of type is renamed, moved or deleted, the types in it are there at every moment of every later publish, with members or items of them and without.
- [ ] A site already in this state publishes again after the upgrade, with nothing to do by hand.
- [ ] A publish never retires a type that nobody removed, and never suggests `--force-retire-types` for one whose file is there.
- [ ] The same on both databases, with several servers, with files and with the schema store.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
