# 982 — Values for each environment survive export and import

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want a field’s value for each environment kept apart, so that production’s address isn’t written over the shared one.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- `crombolo content export` writes one value for a field that has several, the last read (`valueData` in `packages/server/src/seed/export.ts`), though content files can hold `alias@production`. Applied back, it becomes the shared value.
- An import remembers what it brought by field, language and segment, not environment (`appliedValueKey`), so importing again takes one for another and overwrites an edit, with no finding. An answer can’t name an environment either.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Exported and applied back, each environment’s value is as it was, for pages, media and Library items, and in blocks if they can have them.
- [x] An edit to one environment’s value is kept, asked about and answered by itself.
- [x] What was remembered by an earlier release is read without taking one value for another.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The faults, shown first** (`tests/environment-values-cli.test.ts`, `tests/imports-keep-environments.test.ts`): exported and applied back, "About us, live" was the shared title of a page, and the same for a media item and a Library item. An edit to production's value was taken for a change to the shared one, or
passed over. A shared value edited to what production had was overwritten with no finding. No answer could name an environment. A replace straight to Main left an environment's value the file lacks.

- **Exported** by `valueData` (`packages/server/src/seed/export.ts`) under `alias@environment`, as content files were already read.
- **Remembered** by `appliedValueKey` with the environment, and the state says so (`byEnvironment`). `appliedReader` answers nothing for a field of an older record where anything there has a value for an environment, so it is asked about and never mistaken.
- **Answered** as `alias@production`, or `alias@production@culture`, narrower than `alias@culture` and `alias`.
- **Blocks:** a property of a block has no value for each environment. One that holds blocks may, and each is held to the rules for blocks as it would be shown there.
- Where these values are saved (`environment-values-api.ts`, `1009`) is untouched.
