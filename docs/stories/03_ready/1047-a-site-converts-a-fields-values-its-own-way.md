# 1047 — A site converts a field’s values its own way

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 975

## Story

As a developer, I want to say how a field’s values are converted when its editor changes, so that values Crombolo won’t guess at needn’t be corrected by hand.

## Context

Asked for by the maintainer, 2026-12-29. `975` converts what a field holds when it is given another editor, and refuses the change where a value would lose something: “about 20” isn’t a number. The site’s own code may know better.

Read in the 0.118.0 code, 2026-12-31, and nothing run.

- **`defineValueMigration`** in `schema/migrations/*.ts` copies from one field to others. Only `crombolo upgrade check --fix` runs it.
- **`registerConverter`** (`packages/schema/src/value-migrations.ts`) goes before the built-in rules for a pair of editors, wherever `975` converts. `docs/schema-as-code.md` names it in one line and doesn't say where a site calls it. It can't be for one field: `convertValue` is told the item, language and segment, and not the field (`packages/data/src/repositories/recast-fields.ts`).
- **`loadValueMigrations`** reads every file in `schema/migrations/` and takes each for a `defineValueMigration`.
- **What converts:** `upgrade.ts` and `sync.ts` in `packages/schema`, `node-operations.ts` (a publish) and `adapters/content.ts` in `packages/server`.
- **What converts without the site's own rules:** `readInWorkspace`, called in `packages/data/src/repositories/documents.ts` with the built-in ones alone. A workspace that keeps a field by another editor than Main's shows Main's values by those, though its publish uses the site's.
- **A value a site's own converter refuses** is `value-conversion` (`packages/schema/src/check.ts`), which the upgrade policy `pending-allowed` lets go ahead.

`tests/value-converters.test.ts` isn't about this: it tries what a template is given. The tests of `975` are `field-given-another-editor`, `editor-pairs`, `recast-decisions`, `field-editor-in-two-places` and `upgrade`.

The form suggested:

```ts
export default defineConversion({
  field: 'event.attendance', // left out: every field going from one to the other
  from: 'textstring',
  to: 'integer',
  convert: (value) => Number(value.replace(/[^\d]/g, '')),
})
```

## What it waits for

Nothing: `975` is done, and every step is firm. Only decision 3 leans on work to come: a change refuses the files of `schema/migrations/` today (`657`), and `1222` has not yet said whether a change holds them.

## To decide

**1. Where the files are.**

| | Means | For | Against |
|---|---|---|---|
| **A, `schema/migrations/`** | Beside `defineValueMigration`; the file says which it is | One folder for what happens to values. It is in the site's package already | Two kinds in one folder |
| **B, `schema/conversions/`** | A folder of its own | Clear at a glance | A new folder in every list of what a site's files are |

I recommend A.

**2. Whether one can be written in the back office.**

| | Means | For | Against |
|---|---|---|---|
| **A, files only** | A developer writes it and deploys it before the field is changed | It is code, and is reviewed as code | Someone who changes types in the back office can't write one there |
| **B, in the back office too** | A box for the function, in the question asked when an editor changes | It is there when it is needed | Code typed into a dialog that runs over every page |

I recommend A.

**3. Whether a change sent to another site brings its conversion.**

| | Means | For | Against |
|---|---|---|---|
| **A, it must be there already** | The other site refuses the change, naming the value and the file it lacks | As it is for those files today. No code arrives unseen | Two steps: deploy the file, then publish |
| **B, it comes with the change** | The file is one of the change's, for whoever may publish the site's code | One step | Has to be used before it is in place. Needs `1220` and `1222` |

I recommend A, unless `1222` lets a change hold these files anyway.

**4. One function or two.** `defineValueMigration` moves values from one field to others. `defineConversion` changes one field's values where they are.

| | Means | For | Against |
|---|---|---|---|
| **A, two** | Each does one thing | Nothing a site has changes | Two names to learn |
| **B, one, that does both** | `defineValueMigration` gets `from` and `to` | One name | They run at different times, so one name would mean two things |

I recommend A.

**5. The preview in the back office:** when a field is given another editor, how many values change, some before and after, and those that would be lost.

| | Means | For | Against |
|---|---|---|---|
| **A, a story of its own** | This one has `crombolo upgrade check` list them | This stays M and can go now | The screen says only what would be lost, as today |
| **B, here** | Built with it | Whoever changes the field sees it | L, and waits for a board |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first,** a new `tests/site-conversions.test.ts`: a value the built-in rules refuse, converted by the site's own function at a publish. Then each way in the first criterion, and a workspace's reads.
2. **The field is told.** `at` in `ConvertValue` gains the type's and the field's alias, given for a block's own field too.
3. **Which conversion is used** is a function of the list, the field and the two editors: the field's, then the pair's, then the built-in one. Exported and tried with a table.
4. **`defineConversion`** in the supported API (`packages/crombolo/src/schema.ts`), typed from the editors' values. `convert` answers at once: a promise is an answer the editor can't hold.
5. **Loading.** One loader reads `schema/migrations/` and sorts the two kinds. The list belongs to a site and is handed to `sync.ts`, `upgrade.ts`, `node-operations.ts` and `adapters/content.ts`, in place of the one the whole process shares. `registerConverter` goes on working. In development a changed file is read again.
6. **A workspace's reads.** `DocumentRepository` is given the site's conversion where it is made, and hands it to `readInWorkspace`.
7. **One that throws,** or answers what the editor can't hold, is `value-lost`, with what it said.
8. **A change from another site** is converted by what this site has. Where that isn't enough, the refusal names the value and the kind of file to deploy first.
9. **Saying what it does.** `crombolo upgrade check` lists each value before and after, with `-o json`. `crombolo types check` names a file whose field or editors don't fit, by line.
10. **The docs:** `docs/schema-as-code.md`, "A field given another editor", the guide on types, `bun run generate`.

**What is risky.** Step 7 stops the upgrade of a site that relies on `pending-allowed` with a converter that refuses, naming the values. It is told in the release notes, with the way on: correct the value, or have the converter answer something. With several servers the one that publishes converts, so the file goes to all of them first.

An undo needs nothing new: it puts back the rows kept.

## Acceptance criteria

- [ ] A conversion in the site’s files is used wherever a field’s values are converted: the back office, the Management API, a workspace’s publish, a start in development, `crombolo upgrade`, and a change from another site.
- [ ] A change from another site that needs a conversion this site lacks is refused, naming the value and what to deploy.
- [ ] One for a field goes before one for a pair of editors, and either before the built-in rules. It is used for every kind of item, in blocks, languages, history and workspaces.
- [ ] One that throws, or answers what the editor can’t hold, is a value that would be lost: the item is named with what the function said, and nothing is changed.
- [ ] A workspace that keeps a field by another editor than Main's shows Main's values through the site's own conversion, as its publish does.
- [ ] `crombolo upgrade check` lists what each value becomes, with `-o json`, and changes nothing.
- [ ] An undo brings back the values as they were, and not converted back.
- [ ] A type file and a conversion that don’t fit each other, or a field that isn’t there, are said by `crombolo types check` with the file and line.
- [ ] A site that calls `registerConverter` goes on working.
- [ ] It is typed from the editors’ own values, and in the supported API and the guide on types.
- [ ] No new `crombolo` command: `upgrade check` and `types check` say what there is to say. No operation is added: changing a field's editor is in the type pairs of `938`, and one of them uses a site's conversion.
- [ ] Tested on SQLite and Postgres. There is no migration. The release notes say what may now stop an upgrade.

## Design

None here. The preview, in its own story, has a design board drawn and approved first: the question asked when a field is given another editor, with values that change and values that would be lost.

## Size

M without the preview, and L with it.
