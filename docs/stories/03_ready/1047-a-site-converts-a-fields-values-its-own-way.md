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

## Acceptance criteria

- [ ] A conversion in the site’s files is used wherever a field’s values are converted: the back office, the Management API, a workspace’s publish, a start in development, `crombolo upgrade`, and a change from another site.
- [ ] One for a field goes before one for a pair of editors, and either before the built-in rules. It is used for every kind of item, in blocks, languages, drafts, history and workspaces.
- [ ] One that throws, or answers what the editor can’t hold, is a value that would be lost: the item is named with what the function said, and nothing is changed.
- [ ] `crombolo upgrade check` lists what each value becomes, with `-o json`, and changes nothing. A preview in the back office is drawn on a design board first.
- [ ] An undo brings back the values as they were, and not converted back.
- [ ] A type file and a conversion that don’t fit each other, or a field that isn’t there, are said by `crombolo types check` with the file and line.
- [ ] It is typed from the editors’ own values, and in the supported API and the guide on types.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] A workspace that keeps a field by another editor than Main's shows Main's values through the site's own conversion too, as its publish does: today `readInWorkspace` (`packages/data/src/repositories/recast-fields.ts`) is called without it and uses the built-in ones (seen while `1131` was built; not tried).
