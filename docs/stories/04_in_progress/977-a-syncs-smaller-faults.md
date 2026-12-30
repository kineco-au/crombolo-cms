# 977 — A sync’s smaller faults

**Epic:** T — Types and templates · **Priority:** could · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want a sync to say what it did and refuse what won’t work, so that I can trust its report.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A field that varies by language two compositions down isn’t refused on a type that doesn’t vary (`packages/schema/src/validate.ts`).
- A renamed field is reported as removed as well (`sync.ts`).
- An upgrade and a sync take the content and schema locks in opposite orders, so two servers can wait on each other for 15 seconds and fail.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/composed-types.test.ts` and `tests/schema-sync.test.ts`. The third fault was shown and mended by `1069`.
- [x] The first is refused with the path through the compositions.
- [x] A rename is reported once.
- [x] Both take the locks in one order: done by `1069`, and its test passes here.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

- **A field two compositions down:** `crombolo types check`, a save and a sync took the type. A type with the field one composition down was refused, as before.
- **A renamed field:** the sync said `article.intro` was created and `article.summary` retired. Its values were kept, so only the report was wrong.
- **A name used again:** where a renamed field’s old name went to a new field without a `key`, both got the one key, and one of the two was lost without a word. Found while the second was mended, and mended with it.

## Implementation

- `varyingField` (`packages/schema/src/validate.ts`) follows compositions to any depth and gives the way to the field, which the message names where it is longer than one step. `refusedCompositions` (`packages/server/src/adapters/schema-files.ts`), which the back office’s list of compositions is made from, asks the same function.
- `SyncReport` has `renamed` (`packages/schema/src/sync.ts`), a line for each. A renamed field is in neither `created` nor `retired`. `crombolo types sync` says *renamed* before *retired*. Where the retiring of types waits for `--force-retire-types`, the rename is named as one.
- A new field without a `key` no longer takes the key of the field whose old name it has.
- **The locks:** `1069` made an upgrade take the types before the pages. Its test, *go one after the other, neither holding what the other waits for* in `tests/types-beside-others.test.ts`, holds an upgrade beside a sync on both databases.
- **An upgrade stops at such a type:** a site that has one doesn’t start until the type varies too, as with one composition. The release notes say what to do.
- No operation is added and none does something else, so nothing joins the pairs and sequences of 938.
