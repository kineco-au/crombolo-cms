# 630 — Data type settings as Umbraco 19 has them

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 235

## Story

As a developer, I want a data type's settings to be those Umbraco 19's editors and documentation use, so
that the back office can move to 19, and what I read about an editor is true of Crombolo.

## Context

Split 2026-12-17 from story `277`, whose scan of 19.0.0 found that its editors read settings in new
shapes. Umbraco rewrites the stored ones as it upgrades (`Migrations/Upgrade/V_19_0_0`). The values on
pages stay as they are.

**A minimum and a maximum become one range,** `{ min, max }`:

| Editor | Was | Becomes |
| --- | --- | --- |
| Numeric, Decimal | `min`, `max` | `validationRange` |
| Slider | `minVal`, `maxVal` | `validationRange` |
| Multiple Text String | `min`, `max` | `validationLimit` |
| Multi URL Picker, Multi Node Tree Picker | `minNumber`, `maxNumber` | `validationLimit` |
| A Block Grid area | `minAllowed`, `maxAllowed` | `validationLimit` |

A 0 means no limit, but for a slider's minimum, where it is a real one, and an area's, kept as it is.

**One editor per kind of value.** The setting that chose it goes:

| Editor | When | Becomes |
| --- | --- | --- |
| `Umbraco.DropDown.Flexible` | `multiple` is off | `Umbraco.DropDown.Single` |
| `Umbraco.MediaPicker3` | `multiple` is off | `Umbraco.MediaPicker.Single` |
| `Umbraco.MultiUrlPicker` | it holds at most one | `Umbraco.UrlPicker.Single` |
| `Umbraco.Slider` | `enableRange` is on | `Umbraco.Slider.Range` |
| `Umbraco.Label` | its value is not text | `Umbraco.Label.Integer`, `.Decimal`, `.DateTime`, `.Time`, `.BigInt`, `.Text` |

19 also has `Umbraco.DocumentPicker.Multiple` and `Umbraco.MemberPicker.Multiple`, which nothing moves to.

**A minimum no longer means required.** It counts once something is added; whether a property may be
empty is its own `required`. Crombolo enforces a minimum on the server for block editors alone, where a
property with one cannot be published empty today.

**Where Crombolo depends on them:** the presets and the generated editors table
(`packages/schema/src/presets.ts`, `editors.gen.ts`), the types a property has in code
(`packages/crombolo/src/schema.ts`), the values a page reads and the Delivery API answers
(`packages/render/src/values.ts`, `packages/api-delivery/src/output.ts`), which editors hold
references (`property-values.ts`, `content-query.ts`), block validation, translation, and the seeded data
types. Most type files say `min`, `max` and `range` through a preset, so they do not change; those that
name an editor and its settings do.

## Decisions

Taken 2026-12-17, each asked on its own:

1. **Convert to 19's format,** stored and in type files, as Umbraco does. Keeping ours and translating
   for the client was the alternative: a translation to maintain through every later release, and 1.0
   promising to read a format nothing else uses.
2. **A story of its own, before `277`.** The back office stays on 18.2's client meanwhile, so the server
   translates for it. Story `277` removes that translation.
3. **One release, declared breaking.** A server of the release before knows none of the new editors, so old
   servers stop before the upgrade, and going back needs a backup. Reading both formats one release
   before converting was the alternative: no stop, but two stories. Breaking releases end with 1.0, so
   this ships before it or waits for 2.0.
4. **A block editor's minimum follows 19:** it counts once something is added. The upgrade lists the
   properties whose minimum no longer stops an empty value, and changes none. Marking them required,
   and keeping today's rule, were the alternatives.

## Plan

1. **One conversion table** in `packages/core`, old to new and back. The migration, type files, bundles
   and the translation for 18.2's client all use it.
2. **Readers take the new editors:** templates, the Delivery API, search text, translation, content
   queries, references, media access, start folders and block validation. What a template gets stays the
   same: a single dropdown is a list still, a single media picker one item, a single URL picker a list.
3. **The editors table** is generated from 18.2's client, which lacks the new editors. They are in a list
   beside it, which story `277` deletes.
4. **The migration** rewrites data types, in Shared and in workspaces. It is a `contract`, which is what
   makes a release declare itself breaking. Built-in data types are seeded in the new format.
5. **Type files** are read in both formats, and presets write the new one. `crombolo upgrade definitions`
   converts files. The same definitions get a new hash, so a sync takes the old one for theirs, as it
   does for 0.92's.
6. **Bundles, change files and extensions** in the old format are converted as they are read.
7. **18.2's client** is given the old format, and what it saves is converted.

## Acceptance criteria

- [ ] After the upgrade every data type is in the new format, in Shared and in workspaces, and each page
      renders, validates and saves as before, on SQLite and Postgres.
- [ ] The Delivery API's answers and the types a component sees are unchanged.
- [ ] A block property with a minimum may be published empty unless it is required, and the upgrade lists
      each one this changes.
- [ ] Type files in the old format still sync, with no change reported; `crombolo upgrade
      definitions` converts them, and `types show`, `list` and `check` give the new format, with `-o json`.
- [ ] A bundle, a change file and an extension from an earlier release come in converted.
- [ ] 18.2's back office opens and saves each of these data types.
- [ ] The release declares itself breaking, and the upgrade notes say to back up and stop the old servers.
- [ ] `docs/schema-as-code.md`, `docs/data-model.md` and the release notes say what changed.
