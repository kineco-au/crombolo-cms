# 1244 — What is asked before a form’s field goes says how many entries answered it

**Epic:** J — Forms · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1240

## Story

As someone who publishes a change to a form, I want the question asked before a field goes to say how many entries have an answer to it, so that I know what I am accepting.

## Context

`1240` asks before a field of a form with entries is removed or renamed, or the form’s type is. The question says “No pages”, or nothing more at all for a rename, though it is asked because of the entries. The maintainer decided on 2026-12-31 that it names them.

## Plan

1. Tests that fail: a field removed and one renamed, with an answer, with several and with none; the form’s type; in the plan’s JSON, the refusal, and `crombolo workspace publish --dry-run`.
2. The entries over the type are counted by the field’s alias as Main has it, and said in place of “No pages”. The number is `entries` beside the plan’s others.

**The words**, approved by the maintainer on 2026-12-31. A field’s: “… it can be brought back. 3 entries have an answer to it.” And three beside it:

- The type removed: “The form's type "Contact us" is removed; the entries sent with it are kept, and it can be brought back. 3 entries were sent with it.”
- The type renamed: “The type "contactUs" is renamed "enquiry". 3 entries were sent with it.”
- A form with entries, none of which answers the field: “No entries have an answer to it.”

**Who is told.** The number is said to whoever publishes, approves or is refused, who may have no access to the form’s entries. It does tell them something: how many people answered that question. That entries exist, and are why it is asked, they were told before (`1240`). Nothing of what an entry holds, who sent it or when is said, nor which form where a type has several. The number stays, as the maintainer decided.

**A new entry doesn’t ask again.** A loss accepted is asked again once more pages go with it. Visitors send entries all the time, so their number isn’t part of what was accepted.

No command and no operation is added.

## Acceptance criteria

- [x] Removing or renaming a field of a form with entries says how many have an answer to that field, not how many the form has, singular and plural.
- [x] Removing or renaming the form’s type says how many entries were sent with it.
- [x] It is said in a publish’s rehearsal and its refusal, in the list to accept, and in `crombolo`’s words and JSON.
- [x] An answer left blank isn’t counted, and an entry with several values for a field counts once.
- [x] A type with pages as well says both.
- [x] An entry sent after it was accepted doesn’t ask again.
- [x] Nothing of an entry but the number is told.
- [x] The tests fail before the change, and pass after it on SQLite and Postgres; the docs say it.

## Implementation

**What failed first** (SQLite): the new test of `tests/workspace-designers.test.ts` and the two of `tests/workspace-losses-cli.test.ts`, whose type has two entries as well as three pages. Each question lacked its entries. A type removed is a test added with the change.

- `formKeysOver` (`packages/server/src/types-with-entries.ts`) says what the entries over a type are kept under, where `entriesOver` said whether there were any. `entriesWords`, beside it, is every sentence.
- `FormEntryRepository.countOver` counts the entries kept under those keys, or those with an answer to a field that isn’t blank. Entries marked as spam count, as they are kept and can be put back.
- `withLosses` says it for each rename and removal of a type or a field that has entries, in `loses` and in the sentence, with the number in `entries`. The publish screen, a request, a time being set, an import’s plan and `crombolo` all show those two, so none of them was changed but for the number in `crombolo`’s JSON.
- What is accepted is weighed by its pages, media, members and Library items, as before. The number of entries isn’t in it.

No operation changes what it does, so the pairs and sequences are as they were.
