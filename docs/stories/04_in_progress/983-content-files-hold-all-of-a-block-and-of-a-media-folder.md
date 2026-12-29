# 983 — Content files hold all of a block and of a media folder

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want content files to hold everything they are made from, so that applying them back changes nothing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A block in a list shared by all languages loses its text in all but one, and which languages it shows in (`packages/server/src/seed/values.ts`). A segment’s value goes the same way.
- A media folder’s own key and name aren’t written (`seed/export.ts`), so applying the files to the same site finds another folder of that name and is refused.
- The order of Library folders isn’t written.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A block’s text in each language and segment, and where it shows, are in the file and come back.
- [ ] What a content file can’t say is named by the export, never dropped.
- [ ] A site with all of these, exported and applied to itself, reads as unchanged. Applied to an empty site, it is the same site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
