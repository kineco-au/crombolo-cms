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

- [ ] A test shows each fault first, committed failing.
- [ ] A type or data type copied, made or imported into a folder in a workspace stays there however often it is saved, and is published there.
- [ ] A folder’s `isTrashed` is right wherever a folder is answered.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
