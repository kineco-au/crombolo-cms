# 1005 — A type that is refused is not left half made

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who makes types through the API or an agent, I want a type that can’t be made refused with why, so that no half of one is left behind.

## Context

Found by `948`, 2026-12-28, whose tests fail on it: `tests/every-change-has-a-place.test.ts`, "no operation is refused by Main and by a workspace alike".

`POST /member-type` with no alias, or with a space in the alias, answers with a server error: *Nothing was written: schema/member-types/.type.ts would not read back*. The type is in the database and in the list by then, with no file, and the next type with the same alias is told that it is in use.

- `create` in `packages/server/src/adapters/content.ts` saves the type, then writes its file, and only the file’s writer checks the alias (`packages/schema/src/definition-write.ts`).
- Page and media types use the same `create`, and do the same, renamed and copied too (below).

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/type-refused-whole.test.ts`: 62 of its first 73 tests failed.
- [x] An alias that can’t be a type’s is refused before anything is saved, naming it and why, for page, media, member and element types, in Main and in a workspace, when made, renamed and copied. A data
  type’s alias is made from its name, so it is made one that can be, rather than refused. Member types are Main’s alone.
- [x] Whatever else stops the file from being written leaves no type behind, and no new version of the schema.
- [x] A type an earlier release left this way, in the database with no file, can be deleted or given an alias.
- [x] No new `crombolo` command. `docs/schema-as-code.md`, “The backoffice writes files”, says so where it describes a save, with tests on SQLite and Postgres and release notes.

## What the test showed

- **Every kind did it,** not only member types: page, element, media and member types made with no alias, or with `has space`, `1st`, `half-made` or `../outside` answered with a server error and left the row, and
  `schema.ts` a version on. A workspace did it too, and so did renaming a type there is and copying one. Nothing was written outside the folders by `../outside`: the writer read its text back first.
- **Words the language keeps** (`class`, `default`) were taken, with a file that TypeScript can’t load. A data type called *Class* or *New* got one, and one whose name has no letters was called
  `dataType`, the name of the call that makes it.
- **A folder that can’t be written to, a full schema store and a workspace’s file that failed** each left the type. So did a rename onto a file already there.
- **A type left like this** could be deleted already. Saving it as it was answered with a server error, and it stopped every other type from being moved to a folder.

## Implementation

- **One rule,** `definitionAliasProblem` in `packages/schema/src/definition-write.ts`: a name TypeScript can export, that isn’t a word it keeps or the call that makes the kind. `create` and `update` in
  `packages/server/src/adapters/content.ts` ask it before anything is saved, which covers copies and imported `.udt` files. The file’s writer asks it for a new file or a new name, and so does `crombolo types rename`.
- **Kept whole or not at all,** `savedWhole` in `packages/server/src/adapters/schema-files.ts`: the row, its folder, the version, the file and the schema store are one transaction, for types and data types. Where it
  isn’t kept, each file touched is put back, folders made for it go, and the store is sent the files again. The change is recorded after it, as before.
- **A type that names one with no file** is refused by name. The writer used to leave its file out and say nothing.
- **An alias a type has already** is not asked about on a site that keeps no files, so one like `long-kept` can still be saved there. Nor is one like `package` that has its file.
- **Moving a type or folder** leaves out a type left with no file, and logs it.
- **Not covered:** deleting a type, and moving one or a folder, still change the database before the files.

## The runs, 2026-12-28

- SQLite: 230 files that touch types, definitions, workspaces, templates, transfer and upgrades, 3,414 passed and none failed, `every-change-has-a-place` among them. The tests 836 and 947 brought are in it and none
  passes over a refusal. With the last tests added, `type-refused-whole`, `types-rename` and `answers`: 88 passed.
- Postgres: 14 files, `type-refused-whole` among them, 334 passed.
- Not run: the whole suite, the browser suite, the integration files and the load tests, which are run at the end of the release.
