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

- [ ] A test shows each fault first, committed failing.
- [ ] Exported and applied back, each environment’s value is as it was, for pages, media and Library items, and in blocks if they can have them.
- [ ] An edit to one environment’s value is kept, asked about and answered by itself.
- [ ] What was remembered by an earlier release is read without taking one value for another.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
