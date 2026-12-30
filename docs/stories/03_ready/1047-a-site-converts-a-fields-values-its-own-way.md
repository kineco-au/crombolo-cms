# 1047 — A site converts a field’s values its own way

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 975

## Story

As a developer, I want to say how a field’s values are converted when its editor changes, so that values Crombolo won’t guess at needn’t be corrected by hand.

## Context

Asked for by the maintainer, 2026-12-29.

`975` converts what a field holds when it is given another editor, and refuses the change where a value would lose something: “about 20” isn’t a number. The site’s own code may know better.

**What there is today:**

- `defineValueMigration` in `schema/migrations/*.ts` copies from one field to others. Only `crombolo upgrade check --fix` runs it.
- `registerConverter` (`packages/schema/src/value-migrations.ts`) goes before the built-in rules for a pair of editors, wherever `975` converts. It isn’t documented for sites, has no set place to be called from, and can’t be for one field.

**Suggested,** and not settled:

```ts
export default defineConversion({
  field: 'event.attendance', // left out: every field going from one to the other
  from: 'textstring',
  to: 'integer',
  convert: (value) => Number(value.replace(/[^\d]/g, '')),
})
```

**For the maintainer to decide when it is planned:**

- where these files are: `schema/migrations/` beside the others, or a folder of their own;
- whether one can be added in the back office with the change it is for, or only in the site’s files;
- whether a change from another site brings its conversion with it, or needs it there already;
- whether `defineValueMigration` and this become one.

## Plan

**Today.** `convertValue` (`packages/schema/src/value-migrations.ts`) asks a converter registered for the two editors, then the built-in rules. It is told the item, language and segment, not the field, so none can be for one field.
`loadValueMigrations` reads every file in `schema/migrations/` and takes each for a `defineValueMigration`. Where a site's own converter refuses a value, `packages/schema/src/check.ts` calls it `value-conversion`, which the
upgrade policy `pending-allowed` lets go ahead; the third criterion makes it a value that would be lost. `defineValueMigration` is imported from `@crombolo/schema`, which isn't the supported API.

1. **The field in `ConvertValue`:** `at` gains the type's and the field's alias (`packages/data/src/repositories/recast-fields.ts`), given for a block's own field too.
2. **`defineConversion`** in the supported API (`@crombolo/crombolo/schema`), typed from the editors' values. `convert` answers at once: a promise is an answer the editor can't hold.
3. **Loading:** one loader reads the folder and sorts the two kinds. Conversions are kept for each site and handed to `sync.ts`, `upgrade.ts` and `adapters/content.ts` in place of the list the whole process shares.
   In development a changed file is read again.
4. **The order:** for the field, for the two editors, built-in. One that throws, or whose answer `recastValue` can't store, is `value-lost`, with what it said.
5. **A workspace's reads:** `DocumentRepository` is given the site's conversion where it is made and hands it to `readInWorkspace`.
6. **Saying what it does:** `upgrade check` lists each value before and after; `types check` names a file whose field or editors don't fit (`staticProblems`).

An undo needs nothing new: it puts back the rows kept.

**To be decided:** where the files are. The plan is for `schema/migrations/`.

**To be decided:** whether one can be written in the back office. The plan is for files only.

**To be decided:** whether a change from another site brings its conversion. The plan is for one that has to be there already, as those files are refused in a change (`657`); the refusal names the value and the file.

**To be decided:** whether `defineValueMigration` and this become one. The plan keeps two.

**Drawn on a design board first:** the preview, in a type's editor when a field is given another editor: how many values change, some before and after, and those that would be lost with why.

**Tests, failing first:** `tests/value-converters.test.ts` for the field, the order, blocks, history and a throw; a new `tests/site-conversions.test.ts` for each way in the first criterion and the workspace's reads;
`types check` and `upgrade check` in the CLI tests. SQLite and Postgres.

**What may break:** a site that calls `registerConverter` today goes on working, but a value it refuses now stops the upgrade. With several servers, the one that publishes converts, so the file is deployed to all of them first.

**Order:** needs nothing of `1114` to `1125`. No operation is added: changing a field's editor is in the type pairs. Size M; L with the preview, which can be a story of its own.

## Acceptance criteria

- [ ] A conversion in the site’s files is used wherever a field’s values are converted: the back office, the Management API, a workspace’s publish, a start in development, `crombolo upgrade`, and a change from another site.
- [ ] One for a field goes before one for a pair of editors, and either before the built-in rules. It is used for every kind of item, in blocks, languages, drafts, history and workspaces.
- [ ] One that throws, or answers what the editor can’t hold, is a value that would be lost: the item is named with what the function said, and nothing is changed.
- [ ] `crombolo upgrade check` lists what each value becomes, with `-o json`, and changes nothing. A preview in the back office is drawn on a design board first.
- [ ] An undo brings back the values as they were, and not converted back.
- [ ] A type file and a conversion that don’t fit each other, or a field that isn’t there, are said by `crombolo types check` with the file and line.
- [ ] It is typed from the editors’ own values, and in the supported API and the guide on types.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] A workspace that keeps a field by another editor than Main's shows Main's values through the site's own conversion too, as its publish does: today `readInWorkspace` (`packages/data/src/repositories/recast-fields.ts`) is called without it and uses the built-in ones (seen while `1131` was built, and still so in the code; not tried).
