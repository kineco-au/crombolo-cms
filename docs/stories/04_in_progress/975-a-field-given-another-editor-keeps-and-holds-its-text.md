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

- [ ] A test shows each fault first, committed failing.
- [ ] For each pair of built-in editors, a value written before the change and one written after are both read back right, or the change is refused with why, before anything is written.
- [ ] `types check` finds each of the cases above for page, media, member and block types, `--fix` converts them, and the check after it is clean because they are.
- [ ] A field changed back and forth is converted each time.
- [ ] What a template is given for a value doesn’t depend on where the data type was made. Sites that have both are put right by the upgrade, or named by the check.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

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
