# 1240 — A field of a form with entries is asked about before it goes

**Epic:** J — Forms · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1166

## Story

As someone who looks after a site’s forms, I want to be asked before a publish removes or renames a field visitors have answered, so that their answers don’t quietly leave the form’s list and export.

## Context

Found 2026-12-31 by a test of `392` (`tests/workspace-designers.test.ts`, *a form field with entries is accepted first*), run for another story. It passes at `90fa8172d` and fails from `67146c75e`, the next commit: `1166`, where nothing has to be accepted for a type nothing is made of.

`madeOfType` counts pages, media, members, Library items and blocks. An entry is none of them, so a form’s type always looked as if nothing was made of it. A publish then removed or renamed its fields, or the type, with nothing asked.

- **The answers are not lost.** An entry keeps each answer under its field’s alias, in tables of its own that a change of types doesn’t write to.
- **What is lost is the question.** An entry whose field is gone still has the answer, but the form no longer names it.
- **0.117.1 and before ask.** Every removal and rename was accepted by name there. It is only on what will be 0.118.0.

The decision `1166` carries out, nothing to accept for a type with no content, stands: a form with entries has content.

## Plan

1. A test that fails for a removal and a rename, of a form’s entries and of those stored over the type itself.
2. Which types have entries is told from the entries’ form keys and the site’s forms, by a function of what was read. `withLosses` then leaves a removal or a rename of such a type or its fields to be accepted by name.

A field given another editor asks nothing for entries alone: an answer is kept as it was sent. An entry of a form since deleted no longer says which type it was over, so it counts for none.

No command and no operation is added.

## Acceptance criteria

- [x] Removing or renaming a field of a form that has entries, or the form’s type, is refused at a workspace’s publish until it is accepted, and says which.
- [x] The same holds for a type that entries were stored over with no form.
- [x] The entries and their answers are there after the publish.
- [x] A form with no entries still asks for nothing (`1166`).
- [x] The tests fail before the change, and pass after it on SQLite and Postgres; the docs say it.

## Implementation

**What failed first** (SQLite): the test of `392`, and two new ones beside it in `tests/workspace-designers.test.ts`, a field renamed with an entry of the form, and with one stored over its type with no form. Each publish went through with nothing asked. The same removal, published unasked in a trial that isn’t kept, left the entry and its answer as they were.

- `typesWithEntries` (`packages/server/src/types-with-entries.ts`) reads the form keys that have entries and the site’s forms as Main has them; `entriesOver` decides which types they are over, a type composed of the one asked about included.
- `withLosses` asks it only of the types nothing else is made of, and leaves the renames and removals of those, and of their fields, to be accepted by name. The words are what they were: “No pages” is still said, as entries aren’t counted there.
- Nothing is read where no such type is touched, or the site has no entries.

`types check` is as it was: it asks only about a field given another editor, which entries don’t lose anything by.
