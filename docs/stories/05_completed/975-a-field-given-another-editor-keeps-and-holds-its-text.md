# 975 — A field given another editor keeps and holds its text

**Epic:** T — Types and templates · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to change a data type’s editor and have old and new values both kept, so that nothing goes blank.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Storage stays as it was:** a data type given another editor keeps its old storage (`packages/schema/src/sync.ts`, `packages/api-management/src/handlers/data-type.ts`). Text typed in what was a date is dropped unsaid. Over 512 characters in what was a text box fails on Postgres.
- **Values aren’t converted:** `types check --fix` saves the new editor, then looks for what changed and finds nothing (`upgrade.ts`). The next check passes.
- **The second time round:** a field changed to a data type, back, and to it again is taken as converted already, so it goes blank on the live site (`check.ts`, the ledger).
- **Brought back as another type:** a removed field added again with another data type shows its raw form or nothing, though `docs/schema-as-code.md` says that the check tells of it. Media and member types’ fields are never looked at.
- **Made in the back office:** a data type is always stored as text, and by its editor when it comes from a file, so the same field can be `5` on one site and `"5"` on another.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/editor-pairs.test.ts` and `tests/field-given-another-editor.test.ts`: 96 of 96 failed. Every fault in Context held.
- [x] For each pair of built-in editors, a value written before the change and one written after are both read back right, or the change is refused with why, before anything is written. `tests/editor-pairs.test.ts` goes through all 2,116, and fails if an editor is added and not tried.
- [x] `types check` finds each of the cases above for page, media, member and block types, `--fix` converts them, and the check after it is clean because they are. `tests/field-given-another-editor.test.ts`, for each kind. The flag is `crombolo upgrade check --fix`: `types check` has none.
- [x] A field changed back and forth is converted each time. "changed to … and back twice", there and back twice for each kind.
- [x] What a template is given for a value doesn’t depend on where the data type was made. Sites that have both are put right by the upgrade, or named by the check. `tests/values-kept-as-they-are.test.ts`.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes. `docs/schema-as-code.md`, "A field given another editor".

## What each pair did

From `tests/editor-pairs.test.ts`, before any change, on SQLite: one page with a field of each of the 46 built-in editors with a value, and every field given each of the 46 in turn, by a sync of the files. The cells say what became of the value written before, and of one written after. *Right* is read back as the new editor’s own value saying the same, *wrong* as one of another kind (text in a number, JSON in a text box), *blank* as nothing. Of the 2,116, 125 were right for both. None was refused, and none was said.

| From, to | Text | Rich text | Number | Yes or no | Date and time | Date, time, with and without a zone | Lines, tags and lists | One of a list | Colour | Every other |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Text** | right or wrong / right | right / right | wrong / wrong | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right |
| **Rich text** | wrong / right | – | wrong / wrong | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | wrong or blank / right |
| **Number** | wrong / wrong or blank | wrong / wrong or blank | right / right | right or wrong / right | wrong / wrong or blank | wrong / wrong or blank | wrong / wrong or blank | wrong / wrong or blank | wrong / wrong or blank | wrong or blank / wrong or blank |
| **Yes or no** | wrong / wrong or blank | wrong / blank | right / right | – | wrong / blank | wrong / blank | wrong / blank | wrong / blank | wrong / blank | wrong or blank / wrong or blank |
| **Date and time** | wrong / wrong or blank | wrong / blank | wrong / wrong | wrong / blank | – | wrong / blank | wrong / blank | wrong / blank | wrong / blank | wrong / wrong or blank |
| **Date, time, with and without a zone** | right or wrong / right | wrong / right | wrong / wrong | wrong / right | wrong / right | right or wrong / right | wrong / right | wrong / right | wrong / right | wrong or blank / right |
| **Lines, tags and lists** | wrong / right | wrong / right | wrong / wrong | wrong / right | wrong / right | wrong / right | right / right | wrong / right | wrong / right | wrong or blank / right |
| **One of a list** | right or wrong / right | right / right | wrong / wrong | wrong / right | wrong / right | wrong / right | wrong / right | – | wrong / right | wrong / right |
| **Colour** | right or wrong / right | right / right | wrong / wrong | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | – | wrong / right |
| **Every other** | wrong / right | wrong / right | wrong / wrong | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | wrong / right | right or wrong or blank / right |

Editors that share a cell: *Text* is a text box, a text area, Markdown, an email address, plain text and a label. *Lines, tags and lists* are lines of text, tags, a checkbox list and both dropdowns. *Every other* is one whose value points at something or is made in a way only it knows: pickers, links, uploads, blocks, a slider, a colour with a label.

## Implementation

- **The rules** are in one place, `packages/core/src/value-recast.ts`: which editors’ values may be another’s, what each becomes, and why one can’t. It converts where nothing is lost, and says why where something would be. `tests/editor-pairs.test.ts` holds it to that for every pair.
- **What goes through the items** is `packages/data/src/repositories/recast-fields.ts`. It first reads every value the change touches, in columns and in blocks, and says what would be lost. Only then does it write: in place for a sync, a publish, an undo and a save; as twins under the prepared state for `upgrade check --fix`, so the release still serving reads what it did. It goes by what the field was and will be, never by the ledger, which was why a second change left it blank.
- **Everything asks it:** a sync, `upgrade`, a workspace’s publish and its undo, a data type or a type saved in the back office or through the Management API (409), and the check. Items of every kind are held while it writes.
- **In a workspace** a field given another editor reads Main’s values as that editor’s, and used to read empty. Its own values are converted as the change goes live. They can’t be converted ahead, so the check names one that would be lost as in a workspace.
- **Storage follows the editor** wherever a data type is made (`storageOnceGiven`). One that keeps its editor keeps its storage, and a text area made a text box keeps the longer text.

### Choices

- **Migration 181, not the check alone.** `upgrade check --fix` runs only where somebody runs it, and says nothing on a site whose files haven’t changed. Such a data type is one made in the back office, often on a site with no upgrade step of its own, where a template would go on being given `"5"`. So migration 181 (`KeepValuesAsTheyAre`) converts those it can as the site starts on the new release, and leaves whole any data type with a value that isn’t a number or a date. The check names the item (`kept-as-text`), and once it is changed, `--fix` and `upgrade` do the rest.
- **Refused rather than guessed:** `05` as a number, more than 15 digits, a date with a time as a date only, a value not among the options, formatting out of rich text, a time zone. Pickers, links, uploads, blocks, sliders and colours with a label go to nothing else.
- **A live page’s value counts as much as its draft’s.** Changing the draft alone doesn’t settle the check: the live page would lose it. `tests/upgrade.test.ts` now publishes what it changed.
- **An `upgrade` refuses a value that would be lost whatever the site’s policy** (`value-lost`), and `--force` goes ahead. Decided by the maintainer, 2026-12-29. Story `014` lets `pending-allowed`, the default outside production, go ahead over what needs a person. It still does for a value the site’s own converter refuses, and for everything else.
- **A development start refuses too, and says what is in the way.** Decided by the maintainer, 2026-12-29. The message (`schemaRefusal` in `packages/server/src/schema.ts`) names the first five items of each field with why, counts the rest, and gives `crombolo upgrade check` and `crombolo upgrade --force "<reason>"`. A change saved while the server runs is refused with the same message in its log, and the server goes on with what it had. A removed type is forced with `crombolo types sync --force-retire-types`, which its message gives. `tests/integration/refused-start.integration.ts` runs each on a site just refused.
- **A field removed and made again, stored another way, isn’t refused** (`madeAgainApart` in `recast-fields.ts`). What the old one held is kept as it was stored, and a publish asks about it, as `922` decided. One stored alike is converted, or refused where it can’t be.
- **So for one a workspace takes away and makes again while Main’s is live** (`remadeIn` in `recast-fields.ts`). Tried 2026-12-29: it was saved there, and then refused at the publish whatever was accepted (“can’t be changed to this, because what’s in it would be lost”), and it couldn’t be given yet another editor there. The publish asks about it as it does of any field that changes editor (`property-editor-changed`, with how many pages may lose it). Accepted, what fits is converted, what doesn’t is kept as it was stored and is back if the field is text again or the publish is undone, and what was typed there goes live. A workspace’s copy of a field has a key made from Main’s; one made again hasn’t, and that is how it is told from a field given another editor, which is refused as it is saved. `tests/field-made-again.test.ts`.
- **History that can’t be converted** is left as it was written and stops nothing.
- **An editor that isn’t built in** keeps its values as they are, as nothing is known of them, and the check still asks for a converter.

### Runs

On SQLite: the story’s own tests (47 pairs, 58 and 7), all 17 files of the pairs and sequences of operations (3,049) and 191 files round it. On Postgres: the pairs of types, these tests and those round them, 19 files in all, and the tests that rewind migrations. The integration files `first-boot` and `upgrade`, on SQLite. `tests/migrations.test.ts`, “no step claims a release that does not exist yet”, fails until the version is 0.117.0.
