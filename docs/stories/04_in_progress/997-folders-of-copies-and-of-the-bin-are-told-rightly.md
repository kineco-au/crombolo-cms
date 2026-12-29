# 997 — Folders of copies and of the bin are told rightly

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone copying a type into a folder, I want it to stay there when I save it, so that I don’t have to look for it at the top.

## Context

Reported by people who host Crombolo, 2026-12-28, on 0.116.0 with SQLite, each reproduced by them on a new site. Not yet reproduced here.

- **A copy loses its folder:** in a workspace, `POST /document-type/{id}/copy` with a folder as `target`, then `GET` the copy and `PUT` it back with another name. Published, it is at the top. Published without the save, it is in the folder. `/data-type/{id}/copy` is the same.
- **A Library folder in the recycle bin** says `isTrashed: false` at `GET /element/folder/{id}`, though `/recycle-bin/element/root` lists it.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A type or data type copied, made or imported into a folder in a workspace stays there however often it is saved, and is published there.
- [x] A folder’s `isTrashed` is right wherever a folder is answered.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/copied-into-a-folder.test.ts`, committed failing: all 9 failed on SQLite. A copy lost its folder at its first save, as reported. One made in a folder with `parent` lost it at once, with no save. A Library folder in the bin, and one inside it, said that they weren’t.
- **The folder is the file’s** (`packages/server/src/adapters/schema-files.ts`, the workspace’s writer): a save that names no folder writes the definition where its file is. The folder was read from the database, which has none for a workspace. A new one with a `parent` is written in that folder (`adapters/content.ts`).
- **An import** of a new type has no folder to go to, in the back office or the Management API. One over a type that is there is a save of it, so it stays too.
- **`isTrashed`** comes with the folder (`packages/data/src/repositories/folders.ts`), so every folder answered by its id has it. Only the Library’s can be in the bin.
- **Runs.** On SQLite, the story’s own tests (9) and 13 files round them. With `975` after it: all the pairs and sequences of operations (3,049), and its own tests on Postgres.
