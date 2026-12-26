# 895 — Undoing one dictionary change takes no other away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 864

## Story

As someone undoing a change, I want only that change undone, so that nobody else's work goes with it.

## Context

Found by reading while building `864`, 2026-12-26; neither is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. The dictionary's *Import* in the back office isn't recorded as a change. Undoing an earlier dictionary change afterwards takes the import away and says nothing.
2. Two people with open edits to one file at the same time: each edit is kept as the whole text before and after, so undoing one can take part of the other.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] An import in the back office is one change of its own, as `crombolo dictionary import` is since `864`, and can be undone.
- [x] Undoing a change to a file that somebody else has changed since, or during, never takes theirs: it is refused, naming the change in the way, as a later change
      to the same file is refused today.
- [x] The same for every file a change can hold, not only the dictionary.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

Both are faults: `tests/undo-keeps-others-work.test.ts` failed on each before the change, and found a third.

**The import.** The back office's *Import* runs through `writingDictionary` with `alone`, as the command's does since `864`.

**Two people by turns.** An edit joined its author's open change for ten minutes whoever else changed the file, and only a change *begun* later was
in the way. Now a file recorded in a change closes everybody else's open edit that holds it (`#closeOthersOn` in
`packages/data/src/repositories/changes.ts`), for any kind of change, so a later edit is always in a later change and the check that was there finds it.
A page's items are left alone: a page is compared by its versions.

**What earlier releases recorded, or nothing did.** `undoInTheWay` compares each file with what the change left (`standsAt`,
`workspace-schema.ts`). Where they differ and no later change says why, the undo is refused, naming the change that left the file as it
is, or none. This also refuses undoing over a file edited by hand or by a deploy, which the undo wrote over. Two changes recorded across each other
before this release are both refused.

**At one moment.** The third fault: saves of dictionary items at once failed on a unique key, or took each other's words into their
"after". The dictionary, file areas, settings files and languages are now read, written and recorded under the schema's lock
(`oneAtATime`); types were already.
