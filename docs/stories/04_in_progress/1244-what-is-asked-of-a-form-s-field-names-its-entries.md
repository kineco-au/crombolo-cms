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

**Who is told.** The number is said to whoever publishes, approves or is refused, who may have no access to the form’s entries. It does tell them something: how many people answered that question. That entries exist, and are why it is asked, they were told before (`1240`). Nothing of what an entry holds, who sent it or when is said, nor which form where a type has several. The number stays, as the maintainer decided.

**A new entry doesn’t ask again.** A loss accepted is asked again once more pages go with it. Visitors send entries all the time, so their number isn’t part of what was accepted.

No command and no operation is added.

## Acceptance criteria

- [ ] Removing or renaming a field of a form with entries says how many have an answer to that field, not how many the form has, singular and plural.
- [ ] Removing or renaming the form’s type says how many entries were sent with it.
- [ ] It is said in a publish’s rehearsal and its refusal, in the list to accept, and in `crombolo`’s words and JSON.
- [ ] An answer left blank isn’t counted, and an entry with several values for a field counts once.
- [ ] A type with pages as well says both.
- [ ] An entry sent after it was accepted doesn’t ask again.
- [ ] Nothing of an entry but the number is told.
- [ ] The tests fail before the change, and pass after it on SQLite and Postgres; the docs say it.
