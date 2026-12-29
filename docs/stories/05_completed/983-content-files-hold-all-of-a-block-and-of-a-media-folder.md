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

- [x] A test shows each fault first, committed failing.
- [x] A block’s text in each language and segment, and where it shows, are in the file and come back.
- [x] What a content file can’t say is named by the export, never dropped.
- [x] A site with all of these, exported and applied to itself, reads as unchanged. Applied to an empty site, it is the same site.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/content-files-hold-all.test.ts`, on SQLite and Postgres, and `tests/content-file-types.test.ts` for the types. The format is in [bundles](../../bundles.md#values).

What the tests showed, failing first: each fault held. A shared list came back with the last language's text only and shown everywhere; a segment's value was not in the file; a media folder with its own key was made
again beside the first; folders kept no order, in the Library and in media.

- **A block** says `languages` beside `values`, and `showIn` (`packages/server/src/seed/values.ts`). A list that names a segment is written as it is stored.
- **A page's value for a segment** is `title#vip`, as one for an environment is `title@production`.
- **A folder** has a `.folder.ts` where its directory can't say its name, key or order, in media as in the Library.
- **Never dropped.** Each value the export writes is read back as `site apply` would read it (`exportSeed`). One that isn't the same is written as it is stored, and one that can't be is named. So is what an item has beside its fields.
- **Unchanged.** `checkBundle` compares blocks by what they hold and where they show (`blocksCompared`, `packages/core/src/block-exposure.ts`), as two ways to store one list are the same list.
- **No migration.**

Choices:

- `languages` is apart from `values`, not under a code among them as a page's are, so a property whose name is like a code, `to` or `no`, can't be taken for one.
- An order is written only where names don't give it, so files that said none say none still.
