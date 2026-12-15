# 599 — A version restored after its type changed

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M
**Depends on:** 592

## Story

As an editor, I want to restore an old version of a page whose type has changed since
without losing what the page has now, and to be told first what can't come back.

## Context

Found 2026-12-15, reading how a rollback (story `592`) meets a type that has changed. A
rollback puts an old version's values into the type as it is today, as a new draft. From the
code, not yet reproduced; no test of the history or a rollback changes the type in between:

- **A property's editor changed, with no value migration.** Where the new data type stores its
  values in another column, `#appendRows` and `#valuesFromRows`
  (`packages/data/src/repositories/documents.ts`) read that column of the old row, which is
  empty. The comparison shows nothing, and a restore empties the value the page has now.
- **A property that varies by language now, or no longer does.** Values are matched by
  property and language. A whole restore writes the old value under the language it had then
  (none, or one each) and empties the ones there now, so the text seems to vanish.
- **A property added since** is emptied by a whole restore, unsaid.
- **A property removed since** has its value restored where nobody sees it. The comparison
  leaves it out.
- **A block whose element type changed** comes back as it was, and the next save may be
  refused.

Nothing is lost for good: a rollback appends a version, so the one before it can be restored.
What works today and stays: a relabelled property, and a restore of one language or of chosen
properties leaving the rest alone.

A value migration is documented to convert old versions too (`docs/data-model.md`), so a
rollback past one should restore the converted value. That needs a test.

## Decisions

Open, to be asked one at a time before building:

1. **A property added since, on a whole restore.** Keep what it has now, and say so; or empty
   it, as today, and say so.
2. **Text shared then, by language now.** Put it in every language the page has, or in the
   default language alone.
3. **Text by language then, shared now.** Take the default language's, or leave the value the
   page has now and say it can't come back.

## Acceptance criteria

- [ ] Each case in Context is reproduced by a test before it is changed.
- [ ] A restore never empties a value because the old one can't be read in the type as it is
      now: the value the page has is left, and named as not restored.
- [ ] A value whose property has started or stopped varying by language is restored as
      decisions 2 and 3 say, whole or by chosen property.
- [ ] Before a restore, the History tab names the properties it will empty and those that
      can't come back, in plain words, and says nothing where there are none.
- [ ] The comparison shows a removed property's value, marked as no longer on the page.
- [ ] A version from before a value migration compares and restores as converted.
- [ ] Blocks that today's types would refuse are named before the restore.
- [ ] `crombolo content rollback` names the same before it writes, in its JSON output too, and
      `content history` shows what the comparison does, here and with `--profile`.
- [ ] Library items behave the same.
- [ ] Unit tests on SQLite and Postgres, and one browser test of the warning.
- [ ] `docs/data-model.md` says what a rollback does with a type that has changed.
