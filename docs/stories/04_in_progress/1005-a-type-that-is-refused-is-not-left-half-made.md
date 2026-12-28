# 1005 — A type that is refused is not left half made

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who makes types through the API or an agent, I want a type that can’t be made refused with why, so that no half of one is left behind.

## Context

Found by `948`, 2026-12-28, whose tests fail on it: `tests/every-change-has-a-place.test.ts`, "no operation is refused by Main and by a workspace alike".

`POST /member-type` with no alias, or with a space in the alias, answers with a server error: *Nothing was written: schema/member-types/.type.ts would not read back*. The type is in the database and in the list by then, with no file, and the next type with the same alias is told that it is in use.

- `create` in `packages/server/src/adapters/content.ts` saves the type, then writes its file, and only the file’s writer checks the alias (`packages/schema/src/definition-write.ts`).
- Page and media types use the same `create`. Whether they do the same isn’t shown yet.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An alias that can’t be a type’s is refused before anything is saved, naming it and why, for page, media, member, element and data types, in Main and in a workspace, when made, renamed and copied.
- [ ] Whatever else stops the file from being written leaves no type behind, and no new version of the schema.
- [ ] A type an earlier release left this way, in the database with no file, can be deleted or given an alias.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
