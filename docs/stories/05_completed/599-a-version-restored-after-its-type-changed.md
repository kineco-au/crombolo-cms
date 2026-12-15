# 599 — A version restored after its type changed

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 592

## Story

As an editor, I want to restore an old version of a page whose type has changed since
without losing what the page has now, and to be told first what can't come back. And when a
property starts or stops varying by language, I want my pages to keep their text.

## Context

Found 2026-12-15, reading how a rollback (story `592`) meets a type that has changed. A
rollback puts an old version's values into the type as it is today, as a new draft. The first
three cases below, and the type change after them, were reproduced the same day on SQLite with a
throwaway test; the last two are from the code. No test in the suite changes the type in between:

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

**The type change itself strands values, with no restore.** Saving a type
(`ContentTypeRepository.save`) writes the property's new `variations` and leaves its
`property_value` rows as they were. A shared value is then read with no language on a property
that varies, and a language's value with a language on one that doesn't, so the editor shows
nothing, and the next save clears the old rows.

A value migration is documented to convert old versions too (`docs/data-model.md`), so a
rollback past one should restore the converted value. That needs a test: `runUpgrade`'s runner
reads `currentValuesByAlias`, which may convert the current values alone.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **A property added since is kept on a whole restore,** and the editor is told so. One the
   page's history shows had been there, and was empty in that version, is still emptied.
2. **Text shared then, by language now, goes to every language the restore covers:** all of the
   page's on a whole restore, French alone when restoring French. A translation written since is
   replaced in the draft, and named first.
3. **Text by language then, shared now, takes the default language's** on a whole restore or
   when the property is ticked; the other languages' are named as not coming back. Where the
   default language had none, the value now is kept, and named. Restoring one language leaves it
   alone, as story `592` settled for anything shared.
4. **The type change is fixed here too,** not in a story of its own, by rules 2 and 3.
5. **The values are written when the type is saved,** in its transaction, rather than worked out
   at each read or by a command. About fifteen places query `property_value` directly (search,
   tags, references, listings) and need no change.

## Plan

Read from the code 2026-12-15.

**One rule, in one place.** A pure function in `packages/data/src` takes a version's value rows,
the rows now, the properties as they are and the languages, and answers the rows as today's type
holds them, with what it kept, emptied, replaced and could not bring back, and why. The restore,
its plan, the comparison and the command line all read it.

1. **Restore** (`#rollbackRows`): the version's rows go through the rule before scope is
   applied, so `cultures` and `properties` name properties as they vary now. `touched` comes
   from the result, so the check on the editor's languages covers each language the text goes
   to.
2. **A value that can't be read.** The old row holds a value, but not in the column the data
   type uses now: the value now stays, and is named. A changed editor that uses the same column
   is restored as stored, as today; nothing records which editor wrote a value.
3. **Added since.** Properties had no creation date, so migration 127 gives each the newest
   version there was when it was made (`property_type.after_version_id`). A version no later than
   that came before it.
4. **Removed since.** The comparison reads retired properties (`#propertyTypes` with
   `retired`), marked as no longer on the page and without a tick box. A restore no longer
   writes them.
5. **Blocks.** The restored value goes through the validation a save uses
   (`block-validation.ts`); what it refuses is named by block and property, and is still
   restored.
6. **What the editor sees.** `rollbackPlan` answers the lists beside the languages it does now,
   at a new `content/versions/:id/plan` route. The History tab asks for it on restoring and,
   where there is something to say, adds it to the dialog it already has for unpublished
   changes. With nothing to say and nothing unpublished, there is no dialog, as now. Umbraco's
   own rollback gets the same result without the warning.
7. **Command line.** `content rollback` prints the same lists before it writes, gives them in
   `-o json` as `kept`, `emptied`, `replaced` and `notRestored`, and takes `--dry-run` to stop
   there. With `--profile` it reads the new route; an older site without it restores as that
   site does, and the command says the changes could not be listed.
8. **The type change** (`ContentTypeRepository.save`, `language-setting.ts`): for each property
   whose language setting changed, the values of the draft and of what is live are written again
   under the new setting, in batches of 200 pages. A `migrate` version is added only where a
   draft's text would otherwise go live. No cleared rows are needed. It covers every page,
   Library item and media item of the type and of those composed of it, and takes the content
   lock before its transaction, as a page's save does.
9. **Where a type changes:** the back office, `crombolo types`, a schema sync and a workspace's
   merge all save through the repository. A workspace's copy whose language setting differs from
   Shared's reads empty until merged (`#propertyTypes`); it is to read Shared's values by the
   same rule.
10. **Said before a sync or merge:** going from by language to shared, `crombolo schema check`
    and the merge's losses (`workspace-losses.ts`) count the pages whose other languages' text
    leaves the page.

**Left out.** Properties whose setting changed before this release: their pages' values stay
where they are, and a restore brings them back by the rule. Properties inside blocks: a page
reads them either way already (`valuesIn`, `packages/render/src/values.ts`).

**Order.** The failing tests; the rule; restore and compare; the type change; the tab and the
command line; docs.

**Risks.**
- **Live values by language.** Each language has its own published event. The type change must
  leave each live page serving what it served, including where the default language is not live.
- **Nodes of an older release or schema** read by schema state. During a sync they must go on
  reading the old rows; a back-office save makes no new state, so there is nothing to hide
  behind, and nodes agree at once.
- **Time.** Measure a save of a type with 10,000 pages in three languages on both databases
  before settling the statements.

## Acceptance criteria

- [x] Each case in Context is reproduced by a test before it is changed.
- [x] A restore never empties a value because the old one can't be read in the type as it is
      now: the value the page has is left, and named as not restored.
- [x] A property added since keeps its value on a whole restore, and is named.
- [x] A value whose property has started or stopped varying by language is restored as
      decisions 2 and 3 say, whole, in one language or by chosen property.
- [x] A restore that writes a language the editor may not edit is refused, where that language
      is written only because the property varies now.
- [x] Before a restore, the History tab names the properties it will empty, replace or keep and
      those that can't come back, in plain words, and says nothing where there are none.
- [x] The comparison shows each value as the type holds it now, and a removed property's value
      marked as no longer on the page.
- [x] A version from before a value migration compares and restores as converted.
- [x] Blocks that today's types would refuse are named before the restore.
- [x] Changing a property to vary by language, or not to, carries the draft's and the live
      pages' values as decisions 2 and 3 say. No live page goes blank, search, tags and
      references agree with it, and the values before it can still be restored.
- [x] The same through the back office, `crombolo types`, a schema sync and a workspace's merge.
- [x] `crombolo schema check` and a merge say how many pages lose another language's text.
- [x] `crombolo content rollback` names the same before it writes, in its JSON output too, and
      alone with `--dry-run`; `content history compare` shows what the comparison does. Both
      here and with `--profile`, and in the CLI reference.
- [x] Library items behave the same.
- [x] Saving a type with 10,000 pages in three languages is measured on both databases, and the
      figures are in `docs/data-model.md`.
- [x] Unit tests on SQLite and Postgres, and one browser test of the warning.
- [x] `docs/data-model.md` says what a rollback and a change of language setting do with
      existing values; the release notes list both.

## As built (2026-12-15)

- **The rule** is `packages/data/src/language-carry.ts`; the type change,
  `repositories/language-setting.ts`. `rollbackPlan` answers what a restore would do, and the
  History tab, `content rollback` and `content history compare` read it.
- **Found while building:** a value migration and an editor conversion changed only each page's
  latest values. They now convert old versions too (`convertHistory`), and what is live under a
  newer draft.
- **Measured,** 10,000 pages in three languages: 165 ms and 131 ms on SQLite, to and from varying
  by language; 1.7 s and 1.0 s on Postgres.
- **Tests:** `tests/restore-after-type-change.test.ts` on both databases, the suites of what it
  touches, and a browser test of the warning in `history.browser.ts`.
